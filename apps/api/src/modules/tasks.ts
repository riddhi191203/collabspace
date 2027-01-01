import {
  bulkTaskSchema,
  canProject,
  checklistPatchSchema,
  checklistSchema,
  commentSchema,
  createTaskSchema,
  dependencySchema,
  moveTaskSchema,
  taskPatchSchema,
  timeEntrySchema,
  toDay,
  wouldCreateCycle,
} from "@collabspace/shared";
import { Router, type Request } from "express";
import { z } from "zod";
import { accessibleProjects, projectAccess, projectAudience, taskAccess } from "../lib/access";
import { db } from "../lib/core";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { activity, emit } from "../lib/events";
import { asDate, body, ok, param, query } from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { notify } from "../lib/notify";
import { createTask, moveTask, readTask, taskInclude, toTaskDto, updateTask } from "./task-service";

export const taskRouter = Router({ mergeParams: true });
const TX = { timeout: 15_000 };

taskRouter.get("/tasks", async (req, res) => {
  const ctx = req.ws!;
  const projects = await accessibleProjects(ctx);
  const projectId = query(req, "projectId");
  if (projectId && !projects.has(projectId)) throw notFound("Project");
  const deleted = query(req, "deleted") === "true";
  const rows = await db.task.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      projectId: projectId ?? { in: [...projects.keys()] },
      deletedAt: deleted ? { not: null } : null,
      project: projectId ? undefined : { archivedAt: null },
      assignees: query(req, "assignee") === "me" ? { some: { userId: ctx.userId } } : undefined,
      dueDate: query(req, "dueBefore") ? { lte: asDate(query(req, "dueBefore")) ?? undefined } : undefined,
    },
    include: taskInclude,
    orderBy: [{ position: "asc" }, { id: "asc" }],
    take: 1000,
  });
  ok(res, rows.map(toTaskDto));
});

taskRouter.post("/projects/:projectId/tasks", idempotent, async (req, res) => {
  const ctx = req.ws!;
  const projectId = param(req, "projectId");
  await projectAccess(ctx, projectId, "task:create");
  const input = body(req, createTaskSchema);
  const task = await db.$transaction(
    async (tx) =>
      readTask(tx, await createTask(tx, { workspaceId: ctx.workspaceId, projectId, actorId: ctx.userId, input })),
    TX,
  );
  ok(res, task, 201);
});

taskRouter.get("/tasks/:taskId", async (req, res) => {
  const ctx = req.ws!;
  const task = await taskAccess(ctx, param(req, "taskId"), "project:view");
  const projects = await accessibleProjects(ctx);
  const visible = { deletedAt: null, projectId: { in: [...projects.keys()] } };
  const related = {
    include: { project: { select: { key: true } }, status: { select: { category: true, name: true } } },
  };
  const [dto, checklist, comments, versions, history, out, incoming, subtasks, time, attachments, links, followers] =
    await Promise.all([
      readTask(db, task.id),
      db.checklistItem.findMany({ where: { taskId: task.id }, orderBy: { position: "asc" } }),
      db.comment.findMany({ where: { taskId: task.id }, orderBy: { createdAt: "asc" }, take: 200 }),
      db.taskVersion.findMany({ where: { taskId: task.id }, orderBy: { version: "desc" }, take: 30 }),
      db.activityEvent.findMany({ where: { taskId: task.id }, orderBy: { createdAt: "desc" }, take: 30 }),
      db.taskDependency.findMany({ where: { fromId: task.id, to: visible }, include: { to: related } }),
      db.taskDependency.findMany({ where: { toId: task.id, from: visible }, include: { from: related } }),
      db.task.findMany({
        where: { parentId: task.id, deletedAt: null },
        include: taskInclude,
        orderBy: { position: "asc" },
      }),
      db.timeEntry.findMany({ where: { taskId: task.id }, orderBy: { createdAt: "desc" } }),
      db.attachment.findMany({
        where: { taskId: task.id, workspaceId: ctx.workspaceId },
        orderBy: { createdAt: "asc" },
      }),
      db.taskLink.findMany({ where: { taskId: task.id } }),
      db.taskFollower.findMany({ where: { taskId: task.id } }),
    ]);
  const brief = (t: (typeof out)[number]["to"]) => ({
    id: t.id,
    key: `${t.project.key}-${t.number}`,
    title: t.title,
    category: t.status.category,
    projectId: t.projectId,
  });
  ok(res, {
    ...dto,
    checklist,
    comments,
    versions,
    history,
    dependencies: [
      ...out.map((d) => ({ relation: d.type === "BLOCKS" ? "BLOCKS" : "RELATES", task: brief(d.to) })),
      ...incoming.map((d) => ({ relation: d.type === "BLOCKS" ? "BLOCKED_BY" : "RELATES", task: brief(d.from) })),
    ],
    subtasks: subtasks.map(toTaskDto),
    timeEntries: time,
    attachments: attachments.map((a) => ({
      id: a.id,
      name: a.name,
      size: a.size,
      mime: a.mime,
      createdAt: a.createdAt,
    })),
    links,
    following: followers.some((f) => f.userId === ctx.userId),
  });
});

taskRouter.patch("/tasks/:taskId", idempotent, async (req, res) => {
  const ctx = req.ws!;
  const task = await taskAccess(ctx, param(req, "taskId"), "task:update");
  const patch = body(req, taskPatchSchema);
  ok(
    res,
    await db.$transaction(
      (tx) => updateTask(tx, { workspaceId: ctx.workspaceId, taskId: task.id, actorId: ctx.userId, patch }),
      TX,
    ),
  );
});

taskRouter.post("/tasks/:taskId/move", async (req, res) => {
  const ctx = req.ws!;
  const task = await taskAccess(ctx, param(req, "taskId"), "task:update");
  const input = body(req, moveTaskSchema);
  ok(
    res,
    await db.$transaction(
      (tx) => moveTask(tx, { ...input, workspaceId: ctx.workspaceId, taskId: task.id, actorId: ctx.userId }),
      TX,
    ),
  );
});

taskRouter.post("/tasks-bulk", async (req, res) => {
  const ctx = req.ws!;
  const { ids, delete: remove, ...changes } = body(req, bulkTaskSchema);
  const tasks: Awaited<ReturnType<typeof taskAccess>>[] = [];
  for (const id of new Set(ids)) tasks.push(await taskAccess(ctx, id, remove ? "task:delete" : "task:update"));
  await db.$transaction(
    async (tx) => {
      for (const task of tasks) {
        if (remove) await softDelete(tx, ctx.workspaceId, ctx.userId, task);
        else
          await updateTask(tx, {
            workspaceId: ctx.workspaceId,
            taskId: task.id,
            actorId: ctx.userId,
            patch: { ...changes, version: task.version },
          });
      }
    },
    { timeout: 60_000 },
  );
  ok(res, { updated: tasks.length });
});

async function softDelete(
  tx: Parameters<typeof emit>[0],
  workspaceId: string,
  actorId: string,
  task: { id: string; projectId: string; title: string },
) {
  await tx.task.update({ where: { id: task.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
  await activity(tx, {
    workspaceId,
    actorId,
    projectId: task.projectId,
    taskId: task.id,
    verb: "task.deleted",
    detail: { title: task.title },
  });
  await emit(tx, { workspaceId, projectId: task.projectId, type: "task.deleted", entityId: task.id, actorId });
}

taskRouter.delete("/tasks/:taskId", async (req, res) => {
  const ctx = req.ws!;
  const task = await taskAccess(ctx, param(req, "taskId"), "task:delete");
  await db.$transaction((tx) => softDelete(tx, ctx.workspaceId, ctx.userId, task));
  ok(res, { deleted: true });
});

taskRouter.post("/tasks/:taskId/restore", async (req, res) => {
  const ctx = req.ws!;
  const task = await taskAccess(ctx, param(req, "taskId"), "task:delete", { deleted: true });
  await db.$transaction(async (tx) => {
    await tx.task.update({ where: { id: task.id }, data: { deletedAt: null, version: { increment: 1 } } });
    await activity(tx, {
      workspaceId: ctx.workspaceId,
      actorId: ctx.userId,
      projectId: task.projectId,
      taskId: task.id,
      verb: "task.restored",
      detail: { title: task.title },
    });
    await emit(tx, {
      workspaceId: ctx.workspaceId,
      projectId: task.projectId,
      type: "task.created",
      entityId: task.id,
      actorId: ctx.userId,
    });
  });
  ok(res, { restored: true });
});

taskRouter.post("/tasks/:taskId/duplicate", async (req, res) => {
  const ctx = req.ws!;
  const source = await taskAccess(ctx, param(req, "taskId"), "task:create");
  const task = await db.$transaction(async (tx) => {
    const s = await readTask(tx, source.id);
    const audience = await projectAudience(ctx.workspaceId, s.projectId);
    const id = await createTask(tx, {
      workspaceId: ctx.workspaceId,
      projectId: s.projectId,
      actorId: ctx.userId,
      input: {
        title: `${s.title} (copy)`.slice(0, 300),
        description: s.description,
        statusId: s.statusId,
        priority: s.priority,
        labelIds: s.labelIds,
        fields: s.fields,
        assigneeIds: s.assigneeIds.filter((u) => audience.has(u)),
        startDate: s.startDate,
        dueDate: s.dueDate,
        estimateHours: s.estimateHours,
        storyPoints: s.storyPoints,
        milestoneId: s.milestoneId,
        parentId: s.parentId,
      },
    });
    const items = await tx.checklistItem.findMany({ where: { taskId: source.id } });
    await tx.checklistItem.createMany({ data: items.map((i) => ({ taskId: id, text: i.text, position: i.position })) });
    return readTask(tx, id);
  }, TX);
  ok(res, task, 201);
});

/** Moving across projects needs rights on both, and resets everything that is project-scoped. */
taskRouter.post("/tasks/:taskId/transfer", async (req, res) => {
  const ctx = req.ws!;
  const task = await taskAccess(ctx, param(req, "taskId"), "task:delete");
  const { projectId } = body(req, z.strictObject({ projectId: z.string() }));
  await projectAccess(ctx, projectId, "task:create");
  if (projectId === task.projectId) throw badRequest("The task is already in that project");
  const moved = await db.$transaction(async (tx) => {
    const target = await tx.project.update({ where: { id: projectId }, data: { taskCounter: { increment: 1 } } });
    const status = await tx.status.findFirstOrThrow({ where: { projectId }, orderBy: { position: "asc" } });
    const audience = await projectAudience(ctx.workspaceId, projectId);
    await tx.taskAssignee.deleteMany({ where: { taskId: task.id, userId: { notIn: [...audience] } } });
    await tx.taskFollower.deleteMany({ where: { taskId: task.id, userId: { notIn: [...audience] } } });
    await tx.task.updateMany({ where: { parentId: task.id }, data: { parentId: null } });
    await tx.task.update({
      where: { id: task.id },
      data: {
        projectId,
        number: target.taskCounter,
        statusId: status.id,
        sprintId: null,
        milestoneId: null,
        parentId: null,
        fields: {}, // field definitions belong to the old project
        version: { increment: 1 },
      },
    });
    await activity(tx, {
      workspaceId: ctx.workspaceId,
      actorId: ctx.userId,
      projectId,
      taskId: task.id,
      verb: "task.moved",
      detail: { title: task.title },
    });
    await emit(tx, {
      workspaceId: ctx.workspaceId,
      projectId: task.projectId,
      type: "task.deleted",
      entityId: task.id,
      actorId: ctx.userId,
    });
    await emit(tx, {
      workspaceId: ctx.workspaceId,
      projectId,
      type: "task.created",
      entityId: task.id,
      actorId: ctx.userId,
    });
    return readTask(tx, task.id);
  }, TX);
  ok(res, moved);
});

// ---- checklist, followers ----

const touched = (
  tx: Parameters<typeof emit>[0],
  ctx: { workspaceId: string; userId: string },
  task: { id: string; projectId: string },
) =>
  emit(tx, {
    workspaceId: ctx.workspaceId,
    projectId: task.projectId,
    type: "task.updated",
    entityId: task.id,
    actorId: ctx.userId,
  });

taskRouter.post("/tasks/:taskId/checklist", async (req, res) => {
  const task = await taskAccess(req.ws!, param(req, "taskId"), "task:update");
  const { text } = body(req, checklistSchema);
  await db.$transaction(async (tx) => {
    const count = await tx.checklistItem.count({ where: { taskId: task.id } });
    if (count >= 100) throw badRequest("A checklist holds at most 100 items");
    await tx.checklistItem.create({ data: { taskId: task.id, text, position: count } });
    await touched(tx, req.ws!, task);
  });
  ok(res, { added: true }, 201);
});

const checklistItem = async (req: Request) => {
  const task = await taskAccess(req.ws!, param(req, "taskId"), "task:update");
  const item = await db.checklistItem.findFirst({ where: { id: param(req, "itemId"), taskId: task.id } });
  if (!item) throw notFound("Checklist item");
  return { task, item };
};

taskRouter.patch("/tasks/:taskId/checklist/:itemId", async (req, res) => {
  const { task, item } = await checklistItem(req);
  const data = body(req, checklistPatchSchema);
  await db.$transaction(async (tx) => {
    await tx.checklistItem.update({ where: { id: item.id }, data });
    await touched(tx, req.ws!, task);
  });
  ok(res, { saved: true });
});

taskRouter.delete("/tasks/:taskId/checklist/:itemId", async (req, res) => {
  const { task, item } = await checklistItem(req);
  await db.$transaction(async (tx) => {
    await tx.checklistItem.delete({ where: { id: item.id } });
    await touched(tx, req.ws!, task);
  });
  ok(res, { deleted: true });
});

taskRouter.put("/tasks/:taskId/follow", async (req, res) => {
  const task = await taskAccess(req.ws!, param(req, "taskId"), "project:view");
  const { following } = body(req, z.strictObject({ following: z.boolean() }));
  const key = { taskId: task.id, userId: req.ws!.userId };
  if (following) await db.taskFollower.createMany({ data: [key], skipDuplicates: true });
  else await db.taskFollower.deleteMany({ where: key });
  ok(res, { following });
});

// ---- comments ----

taskRouter.post("/tasks/:taskId/comments", async (req, res) => {
  const ctx = req.ws!;
  const task = await taskAccess(ctx, param(req, "taskId"), "comment:create");
  const input = body(req, commentSchema);
  const audience = await projectAudience(ctx.workspaceId, task.projectId);
  const mentions = input.mentionIds.filter((id) => audience.has(id));
  await db.$transaction(async (tx) => {
    const comment = await tx.comment.create({
      data: { workspaceId: ctx.workspaceId, taskId: task.id, authorId: ctx.userId, body: input.body },
    });
    await tx.taskFollower.createMany({ data: [{ taskId: task.id, userId: ctx.userId }], skipDuplicates: true });
    const followers = await tx.taskFollower.findMany({ where: { taskId: task.id } });
    const link = `/w/${ctx.workspaceId}/p/${task.projectId}?task=${task.id}`;
    const base = { workspaceId: ctx.workspaceId, actorId: ctx.userId, link };
    await notify(tx, {
      ...base,
      userIds: mentions,
      kind: "mention",
      title: `${req.auth!.name} mentioned you on "${task.title}"`,
      dedupeKey: `mention:${comment.id}`,
    });
    await notify(tx, {
      ...base,
      userIds: followers.map((f) => f.userId).filter((id) => audience.has(id) && !mentions.includes(id)),
      kind: "comment",
      title: `${req.auth!.name} commented on "${task.title}"`,
      dedupeKey: `comment:${comment.id}`,
    });
    await activity(tx, {
      workspaceId: ctx.workspaceId,
      actorId: ctx.userId,
      projectId: task.projectId,
      taskId: task.id,
      verb: "comment.added",
      detail: { title: task.title },
    });
    await emit(tx, {
      workspaceId: ctx.workspaceId,
      projectId: task.projectId,
      type: "comment.created",
      entityId: task.id,
      actorId: ctx.userId,
    });
  });
  ok(res, { added: true }, 201);
});

taskRouter.delete("/tasks/:taskId/comments/:commentId", async (req, res) => {
  const ctx = req.ws!;
  const task = await taskAccess(ctx, param(req, "taskId"), "comment:create");
  const comment = await db.comment.findFirst({ where: { id: param(req, "commentId"), taskId: task.id } });
  if (!comment) throw notFound("Comment");
  const { role } = await projectAccess(ctx, task.projectId, "project:view");
  if (comment.authorId !== ctx.userId && !canProject(role, "project:update"))
    throw forbidden("You can only delete your own comments");
  await db.$transaction(async (tx) => {
    await tx.comment.delete({ where: { id: comment.id } });
    await touched(tx, ctx, task);
  });
  ok(res, { deleted: true });
});

// ---- dependencies ----

taskRouter.post("/tasks/:taskId/dependencies", async (req, res) => {
  const ctx = req.ws!;
  const task = await taskAccess(ctx, param(req, "taskId"), "task:update");
  const input = body(req, dependencySchema);
  // Looking the target up through the caller's access prevents linking across tenants or into hidden projects.
  const target = await taskAccess(ctx, input.targetId, "project:view");
  if (target.id === task.id) throw badRequest("A task cannot depend on itself");
  const [fromId, toId] = input.type === "BLOCKED_BY" ? [target.id, task.id] : [task.id, target.id];
  const type = input.type === "RELATES" ? "RELATES" : "BLOCKS";

  await db.$transaction(async (tx) => {
    // Serialise dependency writes per workspace: two concurrent inserts could otherwise each pass and form a cycle.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"dep:" + ctx.workspaceId}))`;
    const existing = await tx.taskDependency.findFirst({
      where: {
        OR: [
          { fromId, toId },
          { fromId: toId, toId: fromId },
        ],
      },
    });
    if (existing) throw conflict("These tasks are already linked", undefined, "DEPENDENCY_EXISTS");
    if (type === "BLOCKS") {
      const edges = await tx.taskDependency.findMany({ where: { workspaceId: ctx.workspaceId, type: "BLOCKS" } });
      if (
        wouldCreateCycle(
          edges.map((e) => ({ from: e.fromId, to: e.toId })),
          fromId,
          toId,
        )
      )
        throw conflict("That would create a circular dependency", undefined, "DEPENDENCY_CYCLE");
    }
    await tx.taskDependency.create({ data: { workspaceId: ctx.workspaceId, fromId, toId, type } });
    await touched(tx, ctx, task);
    await touched(tx, ctx, target);
    const assignees = await tx.taskAssignee.findMany({ where: { taskId: toId } });
    const audience = await projectAudience(ctx.workspaceId, toId === task.id ? task.projectId : target.projectId);
    if (type === "BLOCKS")
      await notify(tx, {
        workspaceId: ctx.workspaceId,
        userIds: assignees.map((a) => a.userId).filter((id) => audience.has(id)),
        actorId: ctx.userId,
        kind: "status",
        title: `A blocker was added to "${toId === task.id ? task.title : target.title}"`,
        link: `/w/${ctx.workspaceId}/p/${toId === task.id ? task.projectId : target.projectId}?task=${toId}`,
        dedupeKey: `dep:${fromId}:${toId}`,
      });
  }, TX);
  ok(res, { linked: true }, 201);
});

taskRouter.delete("/tasks/:taskId/dependencies/:targetId", async (req, res) => {
  const ctx = req.ws!;
  const task = await taskAccess(ctx, param(req, "taskId"), "task:update");
  const other = param(req, "targetId");
  await db.$transaction(async (tx) => {
    const { count } = await tx.taskDependency.deleteMany({
      where: {
        workspaceId: ctx.workspaceId,
        OR: [
          { fromId: task.id, toId: other },
          { fromId: other, toId: task.id },
        ],
      },
    });
    if (!count) throw notFound("Dependency");
    await touched(tx, ctx, task);
  });
  ok(res, { removed: true });
});

// ---- history ----

taskRouter.post("/tasks/:taskId/versions/:version/restore", async (req, res) => {
  const ctx = req.ws!;
  const task = await taskAccess(ctx, param(req, "taskId"), "task:update");
  const wanted = Number(param(req, "version"));
  const old = await db.taskVersion.findUnique({ where: { taskId_version: { taskId: task.id, version: wanted || 0 } } });
  if (!old) throw notFound("Version");
  const s = old.snapshot as Record<string, never>;
  const restored = await db.$transaction(async (tx) => {
    // Referenced records may be gone since that version; keep only what still exists.
    const audience = await projectAudience(ctx.workspaceId, task.projectId);
    const status = await tx.status.findFirst({ where: { id: s.statusId, projectId: task.projectId } });
    const labels = await tx.label.findMany({ where: { workspaceId: ctx.workspaceId, id: { in: s.labelIds } } });
    const milestone = s.milestoneId
      ? await tx.milestone.findFirst({ where: { id: s.milestoneId, projectId: task.projectId } })
      : null;
    const sprint = s.sprintId
      ? await tx.sprint.findFirst({ where: { id: s.sprintId, projectId: task.projectId, completedAt: null } })
      : null;
    const parent = s.parentId
      ? await tx.task.findFirst({ where: { id: s.parentId, projectId: task.projectId, deletedAt: null } })
      : null;
    const defined = await tx.customField.findMany({ where: { projectId: task.projectId } });
    const values = (s.fields ?? {}) as Record<string, unknown>;
    const patch = taskPatchSchema.parse({
      ...(s as object),
      fields: Object.fromEntries(defined.map((f) => [f.id, values[f.id] ?? null])),
      statusId: status?.id ?? task.statusId,
      assigneeIds: (s.assigneeIds as string[]).filter((id) => audience.has(id)),
      labelIds: labels.map((l) => l.id),
      milestoneId: milestone?.id ?? null,
      sprintId: sprint?.id ?? null,
      parentId: parent?.id ?? null,
      version: task.version,
      reason: `Restored version ${wanted}`,
    });
    return updateTask(tx, { workspaceId: ctx.workspaceId, taskId: task.id, actorId: ctx.userId, patch });
  }, TX);
  ok(res, restored);
});

// ---- time tracking ----

taskRouter.post("/tasks/:taskId/time", async (req, res) => {
  const task = await taskAccess(req.ws!, param(req, "taskId"), "task:update");
  const input = body(req, timeEntrySchema);
  await db.timeEntry.create({
    data: {
      taskId: task.id,
      userId: req.ws!.userId,
      minutes: input.minutes,
      date: asDate(input.date)!,
      note: input.note,
    },
  });
  ok(res, { logged: true }, 201);
});

taskRouter.post("/tasks/:taskId/timer", async (req, res) => {
  const task = await taskAccess(req.ws!, param(req, "taskId"), "task:update");
  const userId = req.ws!.userId;
  const running = await db.timeEntry.findFirst({ where: { userId, startedAt: { not: null } } });
  if (running) {
    const minutes = Math.min(1440, Math.max(1, Math.round((Date.now() - running.startedAt!.getTime()) / 60_000)));
    await db.timeEntry.update({ where: { id: running.id }, data: { minutes, startedAt: null } });
    if (running.taskId === task.id) return ok(res, { running: false });
  }
  await db.timeEntry.create({
    data: { taskId: task.id, userId, date: asDate(toDay(new Date()))!, startedAt: new Date() },
  });
  ok(res, { running: true });
});

taskRouter.delete("/tasks/:taskId/time/:entryId", async (req, res) => {
  const ctx = req.ws!;
  const task = await taskAccess(ctx, param(req, "taskId"), "task:update");
  const entry = await db.timeEntry.findFirst({ where: { id: param(req, "entryId"), taskId: task.id } });
  if (!entry) throw notFound("Time entry");
  const { role } = await projectAccess(ctx, task.projectId, "project:view");
  if (entry.userId !== ctx.userId && !canProject(role, "project:update"))
    throw forbidden("You can only correct your own time");
  await db.timeEntry.delete({ where: { id: entry.id } });
  ok(res, { deleted: true });
});
