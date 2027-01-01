import { Router, type Response } from "express";
import { createHash } from "node:crypto";
import { z } from "zod";
import { audit } from "../lib/access";
import { requireAuth, startSession } from "../lib/auth";
import { db, log } from "../lib/core";
import { hashPassword, randomToken, safeEqual } from "../lib/crypto";
import { env, isProd } from "../lib/env";
import { forbidden, notFound } from "../lib/errors";
import { ok, param } from "../lib/http";
import { limiter } from "../lib/rate-limit";

const FLOW_COOKIE = "cs_oauth";
const cookieOptions = { httpOnly: true, sameSite: "lax" as const, secure: isProd, path: "/api/v1/auth" };
const flowSchema = z.object({ state: z.string(), verifier: z.string(), next: z.string() });

type Provider = "github" | "google";
interface Profile {
  providerUserId: string;
  name: string;
  /** Only ever an address the provider says it has verified. */
  email: string | undefined;
}

// Goes through the web app's /api proxy, so the session cookie is first-party.
const redirectUri = (provider: Provider) => new URL(`/api/v1/auth/${provider}/callback`, env.APP_URL).href;

/** Resolves a requested landing page, falling back to /app for anything off-site. */
function landing(next: unknown) {
  const app = new URL(env.APP_URL);
  const target = new URL(typeof next === "string" && next.startsWith("/") ? next : "/app", app);
  return target.origin === app.origin ? target.pathname + target.search : "/app";
}

type Failure = "cancelled" | "expired" | "email" | "demo" | "failed";
/** Failures go back to the sign-in page, which turns the code into a message. */
const fail = (res: Response, provider: Provider, reason: Failure) =>
  res.redirect(new URL(`/login?error=${provider}_${reason}`, env.APP_URL).href);

async function call<T>(url: string, schema: z.ZodType<T>, init: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { accept: "application/json", "user-agent": "CollabSpace", ...init.headers },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return schema.parse(await res.json());
}

async function exchange(url: string, body: Record<string, string>) {
  const { access_token } = await call(url, z.object({ access_token: z.string() }), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });
  return { headers: { authorization: `Bearer ${access_token}` } };
}

interface Config {
  clientId: () => string | undefined;
  clientSecret: () => string | undefined;
  authorize: string;
  params: Record<string, string>;
  profile: (code: string, verifier: string) => Promise<Profile>;
}

const credentials = (provider: Provider, code: string, verifier: string) => ({
  client_id: PROVIDERS[provider].clientId()!,
  client_secret: PROVIDERS[provider].clientSecret()!,
  code,
  code_verifier: verifier,
  redirect_uri: redirectUri(provider),
});

const PROVIDERS: Record<Provider, Config> = {
  github: {
    clientId: () => env.GITHUB_CLIENT_ID,
    clientSecret: () => env.GITHUB_CLIENT_SECRET,
    authorize: "https://github.com/login/oauth/authorize",
    params: { scope: "read:user user:email" },
    async profile(code, verifier) {
      const init = await exchange("https://github.com/login/oauth/access_token", credentials("github", code, verifier));
      const [user, emails] = await Promise.all([
        call(
          "https://api.github.com/user",
          z.object({ id: z.number(), login: z.string(), name: z.string().nullish() }),
          init,
        ),
        call(
          "https://api.github.com/user/emails",
          z.array(z.object({ email: z.string(), primary: z.boolean(), verified: z.boolean() })),
          init,
        ),
      ]);
      return {
        providerUserId: String(user.id),
        name: user.name?.trim() || user.login,
        email: emails.find((e) => e.primary && e.verified)?.email,
      };
    },
  },
  google: {
    clientId: () => env.GOOGLE_CLIENT_ID,
    clientSecret: () => env.GOOGLE_CLIENT_SECRET,
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    params: { scope: "openid email profile", response_type: "code", prompt: "select_account" },
    async profile(code, verifier) {
      const init = await exchange("https://oauth2.googleapis.com/token", {
        ...credentials("google", code, verifier),
        grant_type: "authorization_code",
      });
      const user = await call(
        "https://openidconnect.googleapis.com/v1/userinfo",
        z.object({
          sub: z.string(),
          email: z.string().optional(),
          email_verified: z.boolean().optional(),
          name: z.string().optional(),
        }),
        init,
      );
      return {
        providerUserId: user.sub,
        name: user.name?.trim() || user.email?.split("@")[0] || "New member",
        email: user.email_verified ? user.email : undefined,
      };
    },
  },
};
const NAMES = Object.keys(PROVIDERS) as Provider[];
const enabled = (p: Provider) => !!(PROVIDERS[p].clientId() && PROVIDERS[p].clientSecret());

/** Finds or creates the account for a provider identity. Returns null for demo accounts. */
async function accountFor(provider: Provider, profile: { providerUserId: string; name: string; email: string }) {
  const identity = { provider, providerUserId: profile.providerUserId };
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

export const oauthRouter = Router();

oauthRouter.get("/providers", (_req, res) => ok(res, Object.fromEntries(NAMES.map((name) => [name, enabled(name)]))));

oauthRouter.get("/identities", requireAuth, async (req, res) => {
  const rows = await db.oAuthAccount.findMany({
    where: { userId: req.auth!.userId },
    orderBy: { createdAt: "asc" },
  });
  ok(
    res,
    rows.map((r) => ({ provider: r.provider, connectedAt: r.createdAt })),
  );
});

// The account keeps its email, so "Forgot password" still gets its owner back in.
oauthRouter.delete("/identities/:provider", requireAuth, async (req, res) => {
  if (req.auth!.isDemo) throw forbidden("Demo accounts cannot change credentials");
  const { count } = await db.oAuthAccount.deleteMany({
    where: { userId: req.auth!.userId, provider: param(req, "provider") },
  });
  if (!count) throw notFound("Connection");
  await audit(req, "auth.identity_removed", param(req, "provider"), null);
  ok(res, { disconnected: true });
});

// One route per known provider: a `/:provider` pattern would swallow /me, /ticket and the rest.
for (const name of NAMES) {
  const provider = PROVIDERS[name];

  oauthRouter.get(`/${name}`, limiter(30, false), (req, res) => {
    if (!enabled(name)) throw notFound("Route");
    const flow = { state: randomToken(), verifier: randomToken(), next: landing(req.query.next) };
    res.cookie(FLOW_COOKIE, flow, { ...cookieOptions, maxAge: 600_000 });
    const url = new URL(provider.authorize);
    url.search = new URLSearchParams({
      ...provider.params,
      client_id: provider.clientId()!,
      redirect_uri: redirectUri(name),
      state: flow.state,
      code_challenge: createHash("sha256").update(flow.verifier).digest("base64url"),
      code_challenge_method: "S256",
    }).toString();
    res.redirect(url.href);
  });

  oauthRouter.get(`/${name}/callback`, limiter(30, false), async (req, res) => {
    if (!enabled(name)) throw notFound("Route");
    const flow = flowSchema.safeParse(req.cookies?.[FLOW_COOKIE]);
    res.clearCookie(FLOW_COOKIE, cookieOptions); // one attempt per flow
    const { code, state, error } = req.query;
    const back = (reason: Failure) => void fail(res, name, reason);
    if (error) return back("cancelled");
    if (!flow.success || typeof state !== "string" || typeof code !== "string" || !safeEqual(state, flow.data.state))
      return back("expired");
    try {
      const profile = await provider.profile(code, flow.data.verifier);
      const email = profile.email?.trim().toLowerCase();
      if (!email) return back("email");
      const userId = await accountFor(name, { ...profile, name: profile.name.slice(0, 120), email });
      if (!userId) return back("demo");
      await startSession(req, res, userId);
    } catch (e) {
      log.warn({ provider: name, reason: e instanceof Error ? e.message : String(e) }, "sign-in failed");
      return back("failed");
    }
    res.redirect(new URL(landing(flow.data.next), env.APP_URL).href);
  });
}
