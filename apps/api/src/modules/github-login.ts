import { Router, type Response } from "express";
import { createHash } from "node:crypto";
import { z } from "zod";
import { startSession } from "../lib/auth";
import { db, log } from "../lib/core";
import { hashPassword, randomToken, safeEqual } from "../lib/crypto";
import { env, isProd } from "../lib/env";
import { notFound } from "../lib/errors";
import { ok } from "../lib/http";
import { limiter } from "../lib/rate-limit";

const FLOW_COOKIE = "cs_oauth";
const cookieOptions = { httpOnly: true, sameSite: "lax" as const, secure: isProd, path: "/api/v1/auth" };
const flowSchema = z.object({ state: z.string(), verifier: z.string(), next: z.string() });

const enabled = () => !!(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);
// Goes through the web app's /api proxy, so the session cookie is first-party.
const redirectUri = () => new URL("/api/v1/auth/github/callback", env.APP_URL).href;

/** Resolves a requested landing page, falling back to /app for anything off-site. */
function landing(next: unknown) {
  const app = new URL(env.APP_URL);
  const target = new URL(typeof next === "string" && next.startsWith("/") ? next : "/app", app);
  return target.origin === app.origin ? target.pathname + target.search : "/app";
}

/** Failures go back to the sign-in page, which turns the code into a message. */
const fail = (res: Response, reason: "cancelled" | "expired" | "email" | "demo" | "failed") =>
  res.redirect(new URL(`/login?error=github_${reason}`, env.APP_URL).href);

async function github<T>(url: string, schema: z.ZodType<T>, init: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { accept: "application/json", "user-agent": "CollabSpace", ...init.headers },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${new URL(url).pathname}`);
  return schema.parse(await res.json());
}

async function fetchProfile(code: string, verifier: string) {
  const { access_token } = await github(
    "https://github.com/login/oauth/access_token",
    z.object({ access_token: z.string() }),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        code_verifier: verifier,
        redirect_uri: redirectUri(),
      }),
    },
  );
  const init = { headers: { authorization: `Bearer ${access_token}` } };
  const [user, emails] = await Promise.all([
    github(
      "https://api.github.com/user",
      z.object({ id: z.number(), login: z.string(), name: z.string().nullish() }),
      init,
    ),
    github(
      "https://api.github.com/user/emails",
      z.array(z.object({ email: z.string(), primary: z.boolean(), verified: z.boolean() })),
      init,
    ),
  ]);
  return {
    providerUserId: String(user.id),
    name: (user.name?.trim() || user.login).slice(0, 120),
    email: emails.find((e) => e.primary && e.verified)?.email.toLowerCase(),
  };
}

/** Finds or creates the account for a GitHub identity. Returns null for demo accounts. */
async function accountFor(profile: { providerUserId: string; name: string; email: string }) {
  const identity = { provider: "github", providerUserId: profile.providerUserId };
  const linked = await db.oAuthAccount.findUnique({
    where: { provider_providerUserId: identity },
    include: { user: true },
  });
  if (linked) return linked.user.isDemo ? null : linked.user.id;

  const existing = await db.user.findUnique({ where: { email: profile.email } });
  if (existing?.isDemo) return null;
  // Nobody knows this password. "Forgot password" sets a real one.
  const unusable = await hashPassword(randomToken());

  if (!existing) {
    const user = await db.user.create({
      data: {
        name: profile.name,
        email: profile.email,
        passwordHash: unusable,
        emailVerifiedAt: new Date(),
        oauthAccounts: { create: identity },
      },
    });
    return user.id;
  }

  await db.$transaction(async (tx) => {
    // An unconfirmed account may have been registered by someone else using this address,
    // so its password must not survive the real owner arriving.
    if (!existing.emailVerifiedAt) {
      await tx.session.deleteMany({ where: { userId: existing.id } });
      await tx.authToken.deleteMany({ where: { userId: existing.id } });
      await tx.user.update({
        where: { id: existing.id },
        data: { name: profile.name, passwordHash: unusable, emailVerifiedAt: new Date() },
      });
    }
    await tx.oAuthAccount.create({ data: { ...identity, userId: existing.id } });
  });
  return existing.id;
}

export const githubLoginRouter = Router();

githubLoginRouter.get("/providers", (_req, res) => ok(res, { github: enabled() }));

githubLoginRouter.get("/github", limiter(30, false), (req, res) => {
  if (!enabled()) throw notFound("Route");
  const flow = { state: randomToken(), verifier: randomToken(), next: landing(req.query.next) };
  res.cookie(FLOW_COOKIE, flow, { ...cookieOptions, maxAge: 600_000 });
  const url = new URL("https://github.com/login/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID!,
    redirect_uri: redirectUri(),
    scope: "read:user user:email",
    state: flow.state,
    code_challenge: createHash("sha256").update(flow.verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  res.redirect(url.href);
});

githubLoginRouter.get("/github/callback", limiter(30, false), async (req, res) => {
  if (!enabled()) throw notFound("Route");
  const flow = flowSchema.safeParse(req.cookies?.[FLOW_COOKIE]);
  res.clearCookie(FLOW_COOKIE, cookieOptions); // one attempt per flow
  const { code, state, error } = req.query;
  if (error) return void fail(res, "cancelled");
  if (!flow.success || typeof state !== "string" || typeof code !== "string" || !safeEqual(state, flow.data.state))
    return void fail(res, "expired");
  try {
    const profile = await fetchProfile(code, flow.data.verifier);
    if (!profile.email) return void fail(res, "email");
    const userId = await accountFor({ ...profile, email: profile.email });
    if (!userId) return void fail(res, "demo");
    await startSession(req, res, userId);
  } catch (e) {
    log.warn({ reason: e instanceof Error ? e.message : String(e) }, "GitHub sign-in failed");
    return void fail(res, "failed");
  }
  res.redirect(new URL(landing(flow.data.next), env.APP_URL).href);
});
