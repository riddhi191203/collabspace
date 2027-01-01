import type { Request, RequestHandler, Response } from "express";
import { db } from "./core";
import { randomToken, safeEqual, sha256 } from "./crypto";
import { env, isProd } from "./env";
import { AppError, unauthorized } from "./errors";

export const SESSION_COOKIE = "cs_session";
const SESSION_MS = 14 * 86_400_000;

export interface AuthContext {
  userId: string;
  sessionId: string;
  name: string;
  email: string;
  isDemo: boolean;
  csrfToken: string;
}
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

const cookieOptions = { httpOnly: true, sameSite: "lax" as const, secure: isProd, path: "/" };

export async function startSession(req: Request, res: Response, userId: string) {
  const token = randomToken();
  const csrfToken = randomToken(24);
  // A new row on every login, and any presented session is discarded, so a fixed id is useless.
  const previous = req.cookies?.[SESSION_COOKIE];
  if (previous) await db.session.deleteMany({ where: { tokenHash: sha256(previous) } });
  await db.session.create({
    data: {
      userId,
      tokenHash: sha256(token),
      csrfToken,
      userAgent: (req.get("user-agent") ?? "").slice(0, 200),
      expiresAt: new Date(Date.now() + SESSION_MS),
    },
  });
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_MS });
  return csrfToken;
}
export const clearSessionCookie = (res: Response) => res.clearCookie(SESSION_COOKIE, cookieOptions);

export async function loadSession(sessionWhere: { tokenHash: string } | { id: string }): Promise<AuthContext | null> {
  const s = await db.session.findUnique({ where: sessionWhere, include: { user: true } });
  if (!s || s.expiresAt < new Date()) return null;
  if (Date.now() - s.lastSeenAt.getTime() > 300_000)
    await db.session.updateMany({ where: { id: s.id }, data: { lastSeenAt: new Date() } });
  return {
    userId: s.userId,
    sessionId: s.id,
    name: s.user.name,
    email: s.user.email,
    isDemo: s.user.isDemo,
    csrfToken: s.csrfToken,
  };
}

export const requireAuth: RequestHandler = async (req, _res, next) => {
  const token = req.cookies?.[SESSION_COOKIE];
  const auth = token ? await loadSession({ tokenHash: sha256(token) }) : null;
  if (!auth) throw unauthorized();
  req.auth = auth;
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && !safeEqual(req.get("x-csrf-token") ?? "", auth.csrfToken))
    throw new AppError(403, "CSRF", "Your session token is out of date. Reload the page.");
  next();
};

/** Rejects cross-site writes even on routes that have no session yet (login, register). */
export const sameOrigin: RequestHandler = (req, _res, next) => {
  const origin = req.get("origin");
  if (origin && origin !== new URL(env.APP_URL).origin && !["GET", "HEAD", "OPTIONS"].includes(req.method))
    throw new AppError(403, "BAD_ORIGIN", "Request origin is not allowed");
  next();
};
