import { notificationPrefsSchema, toDay, type NotificationPrefs } from "@collabspace/shared";
import { Router } from "express";
import { z } from "zod";
import { accessibleProjects, authorize } from "../lib/access";
import { db } from "../lib/core";
import { body, ok, param, query } from "../lib/http";
import { DEFAULT_PREFS } from "../lib/notify";
import { visibleChannels } from "./messaging";

export const inboxRouter = Router({ mergeParams: true });

inboxRouter.get("/notifications", async (req, res) => {
  const where = { workspaceId: req.ws!.workspaceId, userId: req.ws!.userId };
  const [items, unread] = await Promise.all([
    db.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: 60 }),
    db.notification.count({ where: { ...where, readAt: null } }),
  ]);
  ok(res, { items, unread });
});

inboxRouter.post("/notifications/read-all", async (req, res) => {
  await db.notification.updateMany({
    where: { workspaceId: req.ws!.workspaceId, userId: req.ws!.userId, readAt: null },
    data: { readAt: new Date() },
  });
  ok(res, { saved: true });
});

inboxRouter.patch("/notifications/:id", async (req, res) => {
  const { read } = body(req, z.strictObject({ read: z.boolean() }));
  await db.notification.updateMany({
    where: { id: param(req, "id"), userId: req.ws!.userId, workspaceId: req.ws!.workspaceId },
    data: { readAt: read ? new Date() : null },
  });
  ok(res, { saved: true });
});

inboxRouter.get("/preferences", async (req, res) => {
  const m = await db.membership.findUniqueOrThrow({
    where: { workspaceId_userId: { workspaceId: req.ws!.workspaceId, userId: req.ws!.userId } },
  });
  ok(res, { ...DEFAULT_PREFS, ...(m.notificationPrefs as Partial<NotificationPrefs>) });
});

inboxRouter.put("/preferences", async (req, res) => {
  await db.membership.update({
    where: { workspaceId_userId: { workspaceId: req.ws!.workspaceId, userId: req.ws!.userId } },
    data: { notificationPrefs: body(req, notificationPrefsSchema) },
  });
  ok(res, { saved: true });
});

inboxRouter.get("/activity", async (req, res) => {
  const ctx = authorize(req, "activity:view");
  const projects = [...(await accessibleProjects(ctx)).keys()];
  const projectId = query(req, "projectId");
  const before = query(req, "before");
  const rows = await db.activityEvent.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      ...(projectId
        ? { projectId: projects.includes(projectId) ? projectId : "none" }
        : { OR: [{ projectId: null }, { projectId: { in: projects } }] }),
      ...(before && !Number.isNaN(Date.parse(before)) ? { createdAt: { lt: new Date(before) } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  ok(res, rows);
});

inboxRouter.get("/audit", async (req, res) => {
  const { workspaceId } = authorize(req, "audit:view");
  ok(res, await db.auditLog.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 100 }));
});

interface Hit {
  type: "task" | "project" | "document" | "comment" | "message" | "member";
  id: string;
  title: string;
  snippet: string;
  link: string;
}

/** PostgreSQL full-text search, restricted to what the caller may see before ranking. */
inboxRouter.get("/search", async (req, res) => {
  const ctx = req.ws!;
  const q = (query(req, "q") ?? "").trim().slice(0, 100);
  if (q.length < 2) return ok(res, []);
  const only = query(req, "type");
  const projects = [...(await accessibleProjects(ctx)).keys()];
  const channels = (await visibleChannels(ctx)).map((c) => c.id);
  const w = ctx.workspaceId;
  const guest = ctx.role === "GUEST";
  // Prefix matching on the last word so results appear while typing.
  const terms = q
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);
  if (!terms.length) return ok(res, []);
  const ts = terms.map((t, i) => (i === terms.length - 1 ? `${t}:*` : t)).join(" & ");
  const opts = "StartSel=\u0002,StopSel=\u0003,MaxWords=18,MinWords=8";
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;

  const [tasks, projectHits, docs, comments, messages, members] = await Promise.all([
    db.$queryRaw<Hit[]>`
      SELECT 'task' AS type, t.id, p.key || '-' || t.number || ' ' || t.title AS title,
        ts_headline('english', t.description, to_tsquery('english', ${ts}), ${opts}) AS snippet,
        '/w/' || ${w} || '/p/' || p.id || '?task=' || t.id AS link
      FROM "Task" t JOIN "Project" p ON p.id = t."projectId"
      WHERE t."workspaceId" = ${w} AND t."projectId" = ANY(${projects}) AND t."deletedAt" IS NULL
        AND (to_tsvector('english', t.title || ' ' || t.description) @@ to_tsquery('english', ${ts}) OR p.key || '-' || t.number ILIKE ${like})
      ORDER BY ts_rank(to_tsvector('english', t.title || ' ' || t.description), to_tsquery('english', ${ts})) DESC LIMIT 12`,
    db.$queryRaw<Hit[]>`
      SELECT 'project' AS type, id, name AS title, left(description, 120) AS snippet, '/w/' || ${w} || '/p/' || id AS link
      FROM "Project" WHERE "workspaceId" = ${w} AND id = ANY(${projects})
        AND (to_tsvector('english', name || ' ' || description) @@ to_tsquery('english', ${ts}) OR name ILIKE ${like}) LIMIT 6`,
    db.$queryRaw<Hit[]>`
      SELECT 'document' AS type, id, title, ts_headline('english', text, to_tsquery('english', ${ts}), ${opts}) AS snippet,
        '/w/' || ${w} || '/documents/' || id AS link
      FROM "Document" WHERE "workspaceId" = ${w} AND "deletedAt" IS NULL
        AND ("projectId" = ANY(${projects}) OR ("projectId" IS NULL AND NOT ${guest}))
        AND to_tsvector('english', title || ' ' || text) @@ to_tsquery('english', ${ts}) LIMIT 8`,
    db.$queryRaw<Hit[]>`
      SELECT 'comment' AS type, c.id, t.title, ts_headline('english', c.body, to_tsquery('english', ${ts}), ${opts}) AS snippet,
        '/w/' || ${w} || '/p/' || t."projectId" || '?task=' || t.id AS link
      FROM "Comment" c JOIN "Task" t ON t.id = c."taskId"
      WHERE c."workspaceId" = ${w} AND t."projectId" = ANY(${projects}) AND t."deletedAt" IS NULL
        AND to_tsvector('english', c.body) @@ to_tsquery('english', ${ts}) LIMIT 8`,
    db.$queryRaw<Hit[]>`
      SELECT 'message' AS type, id, 'Message' AS title, ts_headline('english', body, to_tsquery('english', ${ts}), ${opts}) AS snippet,
        '/w/' || ${w} || '/messages?channel=' || "channelId" AS link
      FROM "Message" WHERE "channelId" = ANY(${channels}) AND "deletedAt" IS NULL
        AND to_tsvector('english', body) @@ to_tsquery('english', ${ts}) ORDER BY "createdAt" DESC LIMIT 8`,
    guest
      ? Promise.resolve([] as Hit[])
      : db.$queryRaw<Hit[]>`
      SELECT 'member' AS type, u.id, u.name AS title, u.email AS snippet, '/w/' || ${w} || '/team' AS link
      FROM "Membership" m JOIN "User" u ON u.id = m."userId"
      WHERE m."workspaceId" = ${w} AND (u.name ILIKE ${like} OR u.email ILIKE ${like}) LIMIT 6`,
  ]);
  const all = [...tasks, ...projectHits, ...docs, ...members, ...comments, ...messages];
  ok(res, only ? all.filter((h) => h.type === only) : all);
});

/** Everything the home page needs in one round trip. */
inboxRouter.get("/home", async (req, res) => {
  const ctx = req.ws!;
  const projects = [...(await accessibleProjects(ctx)).keys()];
  const open = {
    workspaceId: ctx.workspaceId,
    projectId: { in: projects },
    deletedAt: null,
    status: { category: { notIn: ["DONE" as const, "CANCELLED" as const] } },
  };
  const pick = {
    id: true,
    title: true,
    number: true,
    projectId: true,
    priority: true,
    dueDate: true,
    project: { select: { key: true, color: true, name: true } },
  };
  const mine = { ...open, assignees: { some: { userId: ctx.userId } } };
  const [assigned, blocked, sprints, activity] = await Promise.all([
    db.task.findMany({
      where: mine,
      select: pick,
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      take: 40,
    }),
    db.task.findMany({
      where: {
        ...mine,
        blockedBy: {
          some: { type: "BLOCKS", from: { deletedAt: null, status: { category: { notIn: ["DONE", "CANCELLED"] } } } },
        },
      },
      select: pick,
      take: 10,
    }),
    db.sprint.findMany({
      where: { projectId: { in: projects }, startedAt: { not: null }, completedAt: null },
      include: {
        project: { select: { name: true } },
        tasks: { where: { deletedAt: null }, select: { status: { select: { category: true } } } },
      },
    }),
    ctx.role === "GUEST"
      ? []
      : db.activityEvent.findMany({
          where: { workspaceId: ctx.workspaceId, OR: [{ projectId: null }, { projectId: { in: projects } }] },
          orderBy: { createdAt: "desc" },
          take: 12,
        }),
  ]);
  const brief = (t: (typeof assigned)[number]) => ({
    id: t.id,
    key: `${t.project.key}-${t.number}`,
    title: t.title,
    projectId: t.projectId,
    projectName: t.project.name,
    color: t.project.color,
    priority: t.priority,
    dueDate: t.dueDate && toDay(t.dueDate),
  });
  ok(res, {
    assigned: assigned.map(brief),
    blocked: blocked.map(brief),
    sprints: sprints.map((s) => ({
      id: s.id,
      name: s.name,
      projectId: s.projectId,
      projectName: s.project.name,
      endDate: toDay(s.endDate),
      total: s.tasks.length,
      done: s.tasks.filter((t) => t.status.category === "DONE").length,
    })),
    activity,
  });
});
