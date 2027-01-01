import {
  canManageMember,
  confirmNameSchema,
  createWorkspaceSchema,
  inviteSchema,
  memberRoleSchema,
  tokenSchema,
  transferSchema,
  updateWorkspaceSchema,
} from "@collabspace/shared";
import { Router, type Request } from "express";
import { audit, authorize } from "../lib/access";
import { requireAuth } from "../lib/auth";
import { db } from "../lib/core";
import { randomToken, sha256, verifyPassword } from "../lib/crypto";
import { env } from "../lib/env";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { activity, emit } from "../lib/events";
import { body, ok, param } from "../lib/http";
import { sendMail } from "../lib/mailer";
import { accessChanged } from "../realtime/access-bus";

const slugify = (name: string) =>
  `${
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 30) || "workspace"
  }-${randomToken(4)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")}`;

export async function createWorkspace(userId: string, name: string, accent?: string) {
  return db.$transaction(async (tx) => {
    const ws = await tx.workspace.create({
      data: { name, accent, slug: slugify(name), members: { create: { userId, role: "OWNER" } } },
    });
    await tx.channel.create({ data: { workspaceId: ws.id, name: "general", kind: "PUBLIC" } });
    await activity(tx, { workspaceId: ws.id, actorId: userId, verb: "workspace.created" });
    return ws;
  });
}

/** Routes that are not scoped to an existing workspace. */
export const workspaceRootRouter = Router();

workspaceRootRouter.post("/workspaces", requireAuth, async (req, res) => {
  const input = body(req, createWorkspaceSchema);
  if (req.auth!.isDemo) throw forbidden("Demo accounts cannot create workspaces");
  const owned = await db.membership.count({ where: { userId: req.auth!.userId, role: "OWNER" } });
  if (owned >= 10) throw forbidden("You can own at most 10 workspaces");
  const ws = await createWorkspace(req.auth!.userId, input.name, input.accent);
  ok(res, { id: ws.id }, 201);
});

async function pendingInvite(token: string) {
  const invite = await db.invitation.findUnique({ where: { tokenHash: sha256(token) }, include: { workspace: true } });
  if (!invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt < new Date()) throw notFound("Invitation");
  return invite;
}

workspaceRootRouter.post("/invitations/preview", async (req, res) => {
  const invite = await pendingInvite(body(req, tokenSchema).token);
  ok(res, { workspace: invite.workspace.name, email: invite.email, role: invite.role });
});

workspaceRootRouter.post("/invitations/accept", requireAuth, async (req, res) => {
  const invite = await pendingInvite(body(req, tokenSchema).token);
  if (invite.email !== req.auth!.email) throw forbidden("This invitation was sent to a different email address");
  const userId = req.auth!.userId;
  await db.$transaction(async (tx) => {
    const { count } = await tx.invitation.updateMany({
      where: { id: invite.id, acceptedAt: null, revokedAt: null },
      data: { acceptedAt: new Date() },
    });
    if (!count) throw conflict("This invitation has already been used");
    await tx.membership.createMany({
      data: [{ workspaceId: invite.workspaceId, userId, role: invite.role }],
      skipDuplicates: true,
    });
    const projects = await tx.project.findMany({
      where: { workspaceId: invite.workspaceId, id: { in: invite.projectIds } },
    });
    await tx.projectMember.createMany({
      data: projects.map((p) => ({
        projectId: p.id,
        userId,
        role: invite.role === "GUEST" ? ("COMMENTER" as const) : ("EDITOR" as const),
      })),
      skipDuplicates: true,
    });
    await activity(tx, { workspaceId: invite.workspaceId, actorId: userId, verb: "member.joined" });
    await emit(tx, { workspaceId: invite.workspaceId, type: "member.joined", entityId: userId, actorId: userId });
  });
  ok(res, { workspaceId: invite.workspaceId });
});

/** Routes under /w/:workspaceId. */
export const workspaceRouter = Router({ mergeParams: true });

workspaceRouter.get("/", async (req, res) => {
  const ws = await db.workspace.findUniqueOrThrow({ where: { id: req.ws!.workspaceId } });
  const used = await db.attachment.aggregate({ where: { workspaceId: ws.id }, _sum: { size: true } });
  ok(res, {
    id: ws.id,
    name: ws.name,
    accent: ws.accent,
    role: req.ws!.role,
    archived: !!ws.archivedAt,
    weeklyCapacityHours: ws.weeklyCapacityHours,
    storage: { used: used._sum.size ?? 0, quota: Number(ws.storageQuotaBytes) },
  });
});

/** The demo workspace is shared, so visitors cannot destroy it or lock each other out. */
const keepDemoIntact = (req: Request) => {
  if (req.auth!.isDemo) throw forbidden("This is switched off in the demo workspace");
};

workspaceRouter.patch("/settings", async (req, res) => {
  const { workspaceId } = authorize(req, "workspace:update");
  await db.workspace.update({ where: { id: workspaceId }, data: body(req, updateWorkspaceSchema) });
  await audit(req, "workspace.updated");
  ok(res, { saved: true });
});

workspaceRouter.post("/settings/archive", async (req, res) => {
  keepDemoIntact(req);
  const { workspaceId } = authorize(req, "workspace:archive");
  const ws = await db.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
  await db.workspace.update({ where: { id: workspaceId }, data: { archivedAt: ws.archivedAt ? null : new Date() } });
  await audit(req, ws.archivedAt ? "workspace.unarchived" : "workspace.archived");
  ok(res, { archived: !ws.archivedAt });
});

workspaceRouter.delete("/settings", async (req, res) => {
  keepDemoIntact(req);
  const { workspaceId } = authorize(req, "workspace:delete");
  const { confirm } = body(req, confirmNameSchema);
  const ws = await db.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
  if (confirm !== ws.name) throw badRequest("Type the workspace name exactly to confirm");
  await audit(req, "workspace.deleted", ws.name, null);
  await db.$transaction([
    // Tasks first: statuses are referenced by tasks without cascade.
    db.task.deleteMany({ where: { workspaceId } }),
    db.comment.deleteMany({ where: { workspaceId } }),
    db.attachment.deleteMany({ where: { workspaceId } }),
    db.activityEvent.deleteMany({ where: { workspaceId } }),
    db.notification.deleteMany({ where: { workspaceId } }),
    db.integration.deleteMany({ where: { workspaceId } }),
    db.shareLink.deleteMany({ where: { workspaceId } }),
    db.workspace.delete({ where: { id: workspaceId } }),
  ]);
  accessChanged(workspaceId);
  ok(res, { deleted: true });
});

workspaceRouter.get("/members", async (req, res) => {
  const { workspaceId, role, userId } = req.ws!;
  let where: { workspaceId: string; userId?: { in: string[] } } = { workspaceId };
  if (role === "GUEST") {
    // Guests see only themselves and people on projects explicitly shared with them.
    const shared = await db.projectMember.findMany({
      where: { project: { workspaceId, members: { some: { userId } } } },
    });
    where = { workspaceId, userId: { in: [...new Set([userId, ...shared.map((m) => m.userId)])] } };
  }
  const members = await db.membership.findMany({
    where,
    include: { user: { select: { name: true, email: true, avatarKey: true } } },
    orderBy: { createdAt: "asc" },
  });
  ok(
    res,
    members.map((m) => ({
      userId: m.userId,
      name: m.user.name,
      email: role === "GUEST" ? null : m.user.email,
      hasAvatar: !!m.user.avatarKey,
      role: m.role,
      weeklyCapacityHours: m.weeklyCapacityHours,
    })),
  );
});

workspaceRouter.patch("/members/:userId", async (req, res) => {
  keepDemoIntact(req);
  const ctx = authorize(req, "members:manage");
  const { role } = body(req, memberRoleSchema);
  const userId = param(req, "userId");
  const target = await db.membership.findUnique({
    where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId } },
  });
  if (!target) throw notFound("Member");
  if (userId === ctx.userId || !canManageMember(ctx.role, target.role, role)) throw forbidden();
  await db.membership.update({ where: { id: target.id }, data: { role } });
  await audit(req, "member.role_changed", `${userId}:${target.role}->${role}`);
  accessChanged(ctx.workspaceId);
  ok(res, { saved: true });
});

workspaceRouter.delete("/members/:userId", async (req, res) => {
  keepDemoIntact(req);
  const userId = param(req, "userId");
  const leaving = userId === req.ws!.userId;
  const ctx = leaving ? req.ws! : authorize(req, "members:manage");
  const { workspaceId } = ctx;
  const target = await db.membership.findUnique({ where: { workspaceId_userId: { workspaceId, userId } } });
  if (!target) throw notFound("Member");
  if (target.role === "OWNER") throw conflict("Transfer ownership before leaving");
  if (!leaving && !canManageMember(ctx.role, target.role)) throw forbidden();
  await db.$transaction(async (tx) => {
    await tx.taskAssignee.deleteMany({ where: { userId, task: { workspaceId } } });
    await tx.taskFollower.deleteMany({ where: { userId, task: { workspaceId } } });
    await tx.projectMember.deleteMany({ where: { userId, project: { workspaceId } } });
    await tx.projectFavorite.deleteMany({ where: { userId, project: { workspaceId } } });
    await tx.channelMember.deleteMany({ where: { userId, channel: { workspaceId } } });
    await tx.notification.deleteMany({ where: { userId, workspaceId } });
    await tx.membership.delete({ where: { id: target.id } });
    await emit(tx, { workspaceId, type: "member.removed", entityId: userId, actorId: ctx.userId });
  });
  await audit(req, leaving ? "member.left" : "member.removed", userId);
  accessChanged(workspaceId);
  ok(res, { removed: true });
});

workspaceRouter.post("/transfer", async (req, res) => {
  keepDemoIntact(req);
  const ctx = authorize(req, "workspace:transfer");
  const input = body(req, transferSchema);
  const me = await db.user.findUniqueOrThrow({ where: { id: ctx.userId } });
  if (!(await verifyPassword(me.passwordHash, input.password))) throw badRequest("Password is incorrect");
  if (input.userId === ctx.userId) throw badRequest("You already own this workspace");
  await db.$transaction(async (tx) => {
    // Demote first: a partial unique index allows only one owner at a time.
    await tx.membership.update({
      where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId: ctx.userId } },
      data: { role: "ADMIN" },
    });
    const { count } = await tx.membership.updateMany({
      where: { workspaceId: ctx.workspaceId, userId: input.userId, role: { not: "GUEST" } },
      data: { role: "OWNER" },
    });
    if (!count) throw badRequest("The new owner must be a member of this workspace");
  });
  await audit(req, "workspace.ownership_transferred", input.userId);
  accessChanged(ctx.workspaceId);
  ok(res, { transferred: true });
});

workspaceRouter.get("/invitations", async (req, res) => {
  const { workspaceId } = authorize(req, "members:invite");
  const invites = await db.invitation.findMany({
    where: { workspaceId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  ok(
    res,
    invites.map((i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expiresAt })),
  );
});

workspaceRouter.post("/invitations", async (req, res) => {
  const ctx = authorize(req, "members:invite");
  const input = body(req, inviteSchema);
  if (req.auth!.isDemo) throw forbidden("Demo accounts cannot invite people");
  if (input.role === "ADMIN" && ctx.role !== "OWNER") throw forbidden("Only the owner can invite admins");
  const member = await db.membership.findFirst({
    where: { workspaceId: ctx.workspaceId, user: { email: input.email } },
  });
  if (member) throw conflict("That person is already a member");
  const recent = await db.invitation.count({
    where: { workspaceId: ctx.workspaceId, createdAt: { gt: new Date(Date.now() - 3_600_000) } },
  });
  if (recent >= 30) throw forbidden("Invitation limit reached. Try again later.");

  const token = randomToken();
  await db.invitation.updateMany({
    where: { workspaceId: ctx.workspaceId, email: input.email, acceptedAt: null },
    data: { revokedAt: new Date() },
  });
  const invite = await db.invitation.create({
    data: {
      workspaceId: ctx.workspaceId,
      email: input.email,
      role: input.role,
      projectIds: input.projectIds,
      tokenHash: sha256(token),
      invitedById: ctx.userId,
      expiresAt: new Date(Date.now() + 7 * 86_400_000),
    },
    include: { workspace: true },
  });
  const url = `${env.APP_URL}/invite?token=${token}`;
  await sendMail({
    to: input.email,
    subject: `Join ${invite.workspace.name} on CollabSpace`,
    text: `${req.auth!.name} invited you to ${invite.workspace.name}.\n\nAccept within 7 days: ${url}`,
  }).catch(() => {}); // the inviter still gets the link below
  await audit(req, "member.invited", input.email);
  // The link is returned once so a workspace works without any email provider configured.
  ok(res, { id: invite.id, url }, 201);
});

workspaceRouter.delete("/invitations/:id", async (req, res) => {
  const { workspaceId } = authorize(req, "members:invite");
  const { count } = await db.invitation.updateMany({
    where: { id: param(req, "id"), workspaceId, acceptedAt: null },
    data: { revokedAt: new Date() },
  });
  if (!count) throw notFound("Invitation");
  ok(res, { revoked: true });
});
