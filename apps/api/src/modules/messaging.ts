import { channelSchema, dmSchema, editMessageSchema, messageSchema, reactionSchema } from "@collabspace/shared";
import type { Channel } from "@collabspace/database";
import { Router } from "express";
import { z } from "zod";
import { accessibleProjects, authorize, membershipOf, projectAccess, type WorkspaceContext } from "../lib/access";
import { db } from "../lib/core";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { emit } from "../lib/events";
import { body, ok, param, query } from "../lib/http";
import { notify } from "../lib/notify";
import { accessChanged } from "../realtime/access-bus";

/** Channels the caller may read. Private and direct channels require membership, even for admins. */
export async function visibleChannels(ctx: WorkspaceContext) {
  const [channels, projects] = await Promise.all([
    db.channel.findMany({
      where: { workspaceId: ctx.workspaceId },
      include: { members: true },
      orderBy: { name: "asc" },
    }),
    accessibleProjects(ctx),
  ]);
  return channels.filter((c) => {
    if (c.projectId && !projects.has(c.projectId)) return false;
    const member = c.members.some((m) => m.userId === ctx.userId);
    if (c.kind !== "PUBLIC") return member;
    return ctx.role !== "GUEST" || !!c.projectId;
  });
}

export async function channelAccess(ctx: WorkspaceContext, channelId: string): Promise<Channel> {
  const channel = (await visibleChannels(ctx)).find((c) => c.id === channelId);
  if (!channel) throw notFound("Channel");
  return channel;
}

export const messagingRouter = Router({ mergeParams: true });

messagingRouter.get("/channels", async (req, res) => {
  const ctx = req.ws!;
  const channels = await visibleChannels(ctx);
  const names = new Map(
    (await db.membership.findMany({ where: { workspaceId: ctx.workspaceId }, include: { user: true } })).map((m) => [
      m.userId,
      m.user.name,
    ]),
  );
  const rows = await Promise.all(
    channels.map(async (c) => {
      const mine = c.members.find((m) => m.userId === ctx.userId);
      const other = c.directKey?.split(":").find((id) => id !== ctx.userId);
      return {
        id: c.id,
        name: c.kind === "DIRECT" ? (names.get(other ?? "") ?? "Former member") : c.name,
        kind: c.kind,
        projectId: c.projectId,
        muted: mine?.muted ?? false,
        unread: await db.message.count({
          where: {
            channelId: c.id,
            deletedAt: null,
            authorId: { not: ctx.userId },
            createdAt: { gt: mine?.lastReadAt ?? c.createdAt },
          },
        }),
      };
    }),
  );
  ok(res, rows);
});

messagingRouter.post("/channels", async (req, res) => {
  const ctx = authorize(req, "channel:create");
  const input = body(req, channelSchema);
  if (input.projectId) await projectAccess(ctx, input.projectId, "task:create");
  if (
    await db.channel.findFirst({ where: { workspaceId: ctx.workspaceId, name: input.name, kind: { not: "DIRECT" } } })
  )
    throw conflict("A channel with that name already exists");
  const members = [ctx.userId];
  for (const userId of input.memberIds) if (await membershipOf(userId, ctx.workspaceId)) members.push(userId);
  const channel = await db.$transaction(async (tx) => {
    const created = await tx.channel.create({
      data: {
        workspaceId: ctx.workspaceId,
        name: input.name,
        projectId: input.projectId,
        kind: input.isPrivate ? "PRIVATE" : "PUBLIC",
        members: { create: [...new Set(members)].map((userId) => ({ userId })) },
      },
    });
    await emit(tx, {
      workspaceId: ctx.workspaceId,
      channelId: input.isPrivate ? created.id : null,
      type: "channel.created",
      entityId: created.id,
    });
    return created;
  });
  accessChanged(ctx.workspaceId);
  ok(res, { id: channel.id }, 201);
});

messagingRouter.post("/dms", async (req, res) => {
  const ctx = authorize(req, "channel:create");
  const { userId } = body(req, dmSchema);
  if (userId === ctx.userId) throw badRequest("Choose someone else");
  const other = await membershipOf(userId, ctx.workspaceId);
  if (!other || other.role === "GUEST") throw notFound("Member");
  const directKey = [ctx.userId, userId].sort().join(":");
  const channel = await db.channel.upsert({
    where: { workspaceId_directKey: { workspaceId: ctx.workspaceId, directKey } },
    create: {
      workspaceId: ctx.workspaceId,
      name: "direct",
      kind: "DIRECT",
      directKey,
      members: { create: [{ userId: ctx.userId }, { userId }] },
    },
    update: {},
  });
  accessChanged(ctx.workspaceId);
  ok(res, { id: channel.id });
});

messagingRouter.get("/channels/:channelId/messages", async (req, res) => {
  const ctx = req.ws!;
  const channel = await channelAccess(ctx, param(req, "channelId"));
  const parentId = query(req, "parentId") ?? null;
  const pinned = query(req, "pinned") === "true";
  const before = query(req, "before");
  // Keyset pagination on (createdAt, id): stable while new messages arrive.
  const cursor = before ? await db.message.findFirst({ where: { id: before, channelId: channel.id } }) : null;
  const rows = await db.message.findMany({
    where: {
      channelId: channel.id,
      ...(pinned ? { pinned: true } : { parentId }),
      ...(cursor
        ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] }
        : {}),
    },
    include: { reactions: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 40,
  });
  const ids = rows.map((r) => r.id);
  const [replies, files] = await Promise.all([
    db.message.groupBy({ by: ["parentId"], where: { parentId: { in: ids }, deletedAt: null }, _count: true }),
    db.attachment.findMany({
      where: { messageId: { in: ids } },
      select: { id: true, name: true, size: true, mime: true, messageId: true },
    }),
  ]);
  ok(res, {
    messages: rows.reverse().map((m) => ({
      ...m,
      body: m.deletedAt ? "" : m.body,
      replyCount: replies.find((r) => r.parentId === m.id)?._count ?? 0,
      attachments: files.filter((f) => f.messageId === m.id),
    })),
    nextCursor: rows.length === 40 ? rows[0]!.id : null,
  });
});

messagingRouter.post("/channels/:channelId/messages", async (req, res) => {
  const ctx = req.ws!;
  const channel = await channelAccess(ctx, param(req, "channelId"));
  const input = body(req, messageSchema);
  if (
    input.parentId &&
    !(await db.message.findFirst({ where: { id: input.parentId, channelId: channel.id, parentId: null } }))
  )
    throw badRequest("Reply to a message in this channel");
  const key = { channelId_clientId: { channelId: channel.id, clientId: input.clientId } };
  const existing = await db.message.findUnique({ where: key });
  if (existing) {
    if (existing.authorId !== ctx.userId) throw conflict("Duplicate message id");
    return ok(res, existing); // retried send
  }
  const message = await db.$transaction(async (tx) => {
    const created = await tx.message.create({
      data: {
        channelId: channel.id,
        authorId: ctx.userId,
        body: input.body,
        clientId: input.clientId,
        parentId: input.parentId,
      },
    });
    await tx.channelMember.upsert({
      where: { channelId_userId: { channelId: channel.id, userId: ctx.userId } },
      create: { channelId: channel.id, userId: ctx.userId },
      update: { lastReadAt: new Date() },
    });
    // Mentions only reach people who can read the channel.
    const mentioned = [];
    for (const userId of input.mentionIds) {
      const member = await membershipOf(userId, ctx.workspaceId);
      if (member && (await visibleChannels(member)).some((c) => c.id === channel.id)) mentioned.push(userId);
    }
    const members = await tx.channelMember.findMany({ where: { channelId: channel.id } });
    const muted = new Set(members.filter((m) => m.muted).map((m) => m.userId));
    const recipients = channel.kind === "DIRECT" ? members.map((m) => m.userId) : mentioned;
    await notify(tx, {
      workspaceId: ctx.workspaceId,
      userIds: recipients.filter((id) => !muted.has(id)),
      actorId: ctx.userId,
      kind: "mention",
      title:
        channel.kind === "DIRECT"
          ? `${req.auth!.name} sent you a message`
          : `${req.auth!.name} mentioned you in #${channel.name}`,
      link: `/w/${ctx.workspaceId}/messages?channel=${channel.id}`,
      // One notification per direct conversation per ten minutes keeps chat from flooding the inbox.
      dedupeKey:
        channel.kind === "DIRECT" ? `dm:${channel.id}:${Math.floor(Date.now() / 600_000)}` : `msg:${created.id}`,
    });
    await emit(tx, {
      workspaceId: ctx.workspaceId,
      channelId: channel.id,
      type: "message.created",
      entityId: channel.id,
      actorId: ctx.userId,
    });
    return created;
  });
  ok(res, message, 201);
});

const messageOf = async (ctx: WorkspaceContext, channelId: string, messageId: string) => {
  const channel = await channelAccess(ctx, channelId);
  const message = await db.message.findFirst({ where: { id: messageId, channelId: channel.id, deletedAt: null } });
  if (!message) throw notFound("Message");
  return { channel, message };
};
const updated = (ctx: WorkspaceContext, channelId: string) =>
  db.$transaction((tx) =>
    emit(tx, {
      workspaceId: ctx.workspaceId,
      channelId,
      type: "message.updated",
      entityId: channelId,
      actorId: ctx.userId,
    }),
  );

messagingRouter.patch("/channels/:channelId/messages/:messageId", async (req, res) => {
  const { channel, message } = await messageOf(req.ws!, param(req, "channelId"), param(req, "messageId"));
  if (message.authorId !== req.ws!.userId) throw forbidden("You can only edit your own messages");
  await db.message.update({
    where: { id: message.id },
    data: { body: body(req, editMessageSchema).body, editedAt: new Date() },
  });
  await updated(req.ws!, channel.id);
  ok(res, { saved: true });
});

messagingRouter.delete("/channels/:channelId/messages/:messageId", async (req, res) => {
  const ctx = req.ws!;
  const { channel, message } = await messageOf(ctx, param(req, "channelId"), param(req, "messageId"));
  if (message.authorId !== ctx.userId && !(["OWNER", "ADMIN"].includes(ctx.role) && channel.kind !== "DIRECT"))
    throw forbidden("You can only delete your own messages");
  await db.message.update({ where: { id: message.id }, data: { deletedAt: new Date(), body: "", pinned: false } });
  await updated(ctx, channel.id);
  ok(res, { deleted: true });
});

messagingRouter.put("/channels/:channelId/messages/:messageId/pin", async (req, res) => {
  const { channel, message } = await messageOf(req.ws!, param(req, "channelId"), param(req, "messageId"));
  if (req.ws!.role === "GUEST") throw forbidden();
  await db.message.update({
    where: { id: message.id },
    data: { pinned: body(req, z.strictObject({ pinned: z.boolean() })).pinned },
  });
  await updated(req.ws!, channel.id);
  ok(res, { saved: true });
});

messagingRouter.post("/channels/:channelId/messages/:messageId/reactions", async (req, res) => {
  const { channel, message } = await messageOf(req.ws!, param(req, "channelId"), param(req, "messageId"));
  const key = { messageId: message.id, userId: req.ws!.userId, emoji: body(req, reactionSchema).emoji };
  const { count } = await db.messageReaction.deleteMany({ where: key });
  if (!count) await db.messageReaction.create({ data: key });
  await updated(req.ws!, channel.id);
  ok(res, { reacted: !count });
});

messagingRouter.put("/channels/:channelId/state", async (req, res) => {
  const channel = await channelAccess(req.ws!, param(req, "channelId"));
  const { muted, read } = body(req, z.strictObject({ muted: z.boolean().optional(), read: z.boolean().optional() }));
  const key = { channelId: channel.id, userId: req.ws!.userId };
  const data = { muted, lastReadAt: read ? new Date() : undefined };
  await db.channelMember.upsert({ where: { channelId_userId: key }, create: { ...key, ...data }, update: data });
  ok(res, { saved: true });
});
