import {
  changePasswordSchema,
  deleteAccountSchema,
  emailOnlySchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  tokenSchema,
  updateProfileSchema,
} from "@collabspace/shared";
import { Router, type Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { audit } from "../lib/access";
import { clearSessionCookie, loadSession, requireAuth, SESSION_COOKIE, startSession } from "../lib/auth";
import { db } from "../lib/core";
import { hashPassword, randomToken, sha256, signTicket, verifyPassword } from "../lib/crypto";
import { env } from "../lib/env";
import { AppError, badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { body, ok, param } from "../lib/http";
import { sendMail } from "../lib/mailer";

/**
 * Behind a hosting proxy many visitors can share one address, so the strict limit is per address
 * and account; a looser per-address ceiling still slows someone trying many accounts.
 */
const limiter = (limit: number, byAccount = true) =>
  rateLimit({
    windowMs: 15 * 60_000,
    limit,
    keyGenerator: (req) => {
      const address = ipKeyGenerator(req.ip ?? "unknown");
      const email = (req.body as { email?: unknown } | undefined)?.email;
      return byAccount && typeof email === "string" ? `${address}|${email.trim().toLowerCase()}` : address;
    },
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: () => env.NODE_ENV === "test" && !process.env.TEST_RATE_LIMIT,
    handler: () => {
      throw new AppError(429, "RATE_LIMITED", "Too many attempts. Wait a few minutes and try again.");
    },
  });
const loginLimit = [limiter(100, false), limiter(10)] as const;
const mailLimit = [limiter(30, false), limiter(6)] as const;

// Verifying a real hash for unknown emails keeps response timing the same.
const dummyHash = await hashPassword(randomToken());

async function sendToken(userId: string, email: string, kind: "verify" | "reset") {
  const token = randomToken();
  await db.authToken.updateMany({ where: { userId, kind, usedAt: null }, data: { usedAt: new Date() } });
  await db.authToken.create({
    data: {
      userId,
      kind,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + (kind === "verify" ? 86_400_000 : 3_600_000)),
    },
  });
  const path = kind === "verify" ? "/verify-email" : "/reset-password";
  await sendMail({
    to: email,
    subject: kind === "verify" ? "Confirm your CollabSpace email" : "Reset your CollabSpace password",
    text: `${kind === "verify" ? "Confirm your email" : "Choose a new password"} using this link:\n\n${env.APP_URL}${path}?token=${token}\n\nIf you did not ask for this, ignore this message.`,
  });
}

/** Marks a token used atomically so it works exactly once. */
async function consumeToken(token: string, kind: "verify" | "reset") {
  const tokenHash = sha256(token);
  const { count } = await db.authToken.updateMany({
    where: { tokenHash, kind, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  if (!count) throw badRequest("This link is invalid or has expired");
  return (await db.authToken.findUniqueOrThrow({ where: { tokenHash } })).userId;
}

const notDemo = (req: Request) => {
  if (req.auth!.isDemo) throw forbidden("Demo accounts cannot change credentials");
};

export const authRouter = Router();

authRouter.post("/register", ...mailLimit, async (req, res) => {
  const input = body(req, registerSchema);
  const existing = await db.user.findUnique({ where: { email: input.email } });
  const passwordHash = await hashPassword(input.password);
  if (existing) {
    await sendMail({
      to: existing.email,
      subject: "You already have a CollabSpace account",
      text: `Someone tried to register with this address. Sign in at ${env.APP_URL}/login or reset your password.`,
    });
  } else {
    const user = await db.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash,
        emailVerifiedAt: env.AUTO_VERIFY_EMAIL ? new Date() : null,
      },
    });
    if (!env.AUTO_VERIFY_EMAIL) await sendToken(user.id, user.email, "verify");
  }
  // Same response either way: never reveal whether an address is registered.
  ok(res, { verificationRequired: !env.AUTO_VERIFY_EMAIL }, 201);
});

authRouter.post("/verify-email", ...loginLimit, async (req, res) => {
  const userId = await consumeToken(body(req, tokenSchema).token, "verify");
  await db.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
  ok(res, { verified: true });
});

authRouter.post("/resend-verification", ...mailLimit, async (req, res) => {
  const { email } = body(req, emailOnlySchema);
  const user = await db.user.findUnique({ where: { email } });
  if (user && !user.emailVerifiedAt) await sendToken(user.id, user.email, "verify");
  ok(res, { sent: true });
});

authRouter.post("/login", ...loginLimit, async (req, res) => {
  const input = body(req, loginSchema);
  const user = await db.user.findUnique({ where: { email: input.email } });
  const valid = await verifyPassword(user?.passwordHash ?? dummyHash, input.password);
  if (!user || !valid) {
    await audit(req, "auth.login_failed", "", null);
    throw new AppError(401, "BAD_CREDENTIALS", "Email or password is incorrect");
  }
  if (!user.emailVerifiedAt) throw new AppError(403, "EMAIL_NOT_VERIFIED", "Confirm your email before signing in");
  const csrfToken = await startSession(req, res, user.id);
  ok(res, { csrfToken });
});

authRouter.post("/forgot-password", ...mailLimit, async (req, res) => {
  const { email } = body(req, emailOnlySchema);
  const user = await db.user.findUnique({ where: { email } });
  if (user && !user.isDemo) await sendToken(user.id, user.email, "reset");
  ok(res, { sent: true });
});

authRouter.post("/reset-password", ...loginLimit, async (req, res) => {
  const input = body(req, resetPasswordSchema);
  const userId = await consumeToken(input.token, "reset");
  await db.$transaction([
    db.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(input.password), emailVerifiedAt: new Date() },
    }),
    db.session.deleteMany({ where: { userId } }),
  ]);
  ok(res, { reset: true });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const user = await db.user.findUniqueOrThrow({
    where: { id: req.auth!.userId },
    include: { memberships: { include: { workspace: true }, orderBy: { createdAt: "asc" } } },
  });
  ok(res, {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      theme: user.theme,
      isDemo: user.isDemo,
      hasAvatar: !!user.avatarKey,
    },
    csrfToken: req.auth!.csrfToken,
    workspaces: user.memberships.map((m) => ({
      id: m.workspace.id,
      name: m.workspace.name,
      accent: m.workspace.accent,
      role: m.role,
      archived: !!m.workspace.archivedAt,
    })),
  });
});

authRouter.get("/ticket", requireAuth, (req, res) => ok(res, { ticket: signTicket(req.auth!.sessionId) }));

authRouter.post("/logout", requireAuth, async (req, res) => {
  await db.session.deleteMany({ where: { id: req.auth!.sessionId } });
  clearSessionCookie(res);
  ok(res, { signedOut: true });
});

authRouter.post("/logout-all", requireAuth, async (req, res) => {
  await db.session.deleteMany({ where: { userId: req.auth!.userId } });
  clearSessionCookie(res);
  ok(res, { signedOut: true });
});

authRouter.get("/sessions", requireAuth, async (req, res) => {
  const sessions = await db.session.findMany({ where: { userId: req.auth!.userId }, orderBy: { lastSeenAt: "desc" } });
  ok(
    res,
    sessions.map((s) => ({
      id: s.id,
      userAgent: s.userAgent,
      createdAt: s.createdAt,
      lastSeenAt: s.lastSeenAt,
      current: s.id === req.auth!.sessionId,
    })),
  );
});

authRouter.delete("/sessions/:id", requireAuth, async (req, res) => {
  const { count } = await db.session.deleteMany({ where: { id: param(req, "id"), userId: req.auth!.userId } });
  if (!count) throw notFound("Session");
  ok(res, { revoked: true });
});

authRouter.patch("/profile", requireAuth, async (req, res) => {
  await db.user.update({ where: { id: req.auth!.userId }, data: body(req, updateProfileSchema) });
  ok(res, { saved: true });
});

authRouter.post("/password", requireAuth, ...loginLimit, async (req, res) => {
  notDemo(req);
  const input = body(req, changePasswordSchema);
  const user = await db.user.findUniqueOrThrow({ where: { id: req.auth!.userId } });
  if (!(await verifyPassword(user.passwordHash, input.currentPassword)))
    throw badRequest("Current password is incorrect");
  await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(input.newPassword) } }),
    db.session.deleteMany({ where: { userId: user.id, id: { not: req.auth!.sessionId } } }),
  ]);
  ok(res, { saved: true });
});

authRouter.delete("/account", requireAuth, ...loginLimit, async (req, res) => {
  notDemo(req);
  const { password } = body(req, deleteAccountSchema);
  const userId = req.auth!.userId;
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { memberships: true } });
  if (!(await verifyPassword(user.passwordHash, password))) throw badRequest("Password is incorrect");
  if (user.memberships.some((m) => m.role === "OWNER"))
    throw conflict("Transfer or delete the workspaces you own before deleting your account");
  await db.$transaction([
    db.taskAssignee.deleteMany({ where: { userId } }),
    db.taskFollower.deleteMany({ where: { userId } }),
    db.projectMember.deleteMany({ where: { userId } }),
    db.projectFavorite.deleteMany({ where: { userId } }),
    db.documentFavorite.deleteMany({ where: { userId } }),
    db.channelMember.deleteMany({ where: { userId } }),
    db.notification.deleteMany({ where: { userId } }),
    db.user.delete({ where: { id: userId } }),
  ]);
  clearSessionCookie(res);
  ok(res, { deleted: true });
});

export { loadSession, SESSION_COOKIE };
