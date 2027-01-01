import {
  createProjectSchema,
  customFieldSchema,
  labelSchema,
  milestoneSchema,
  projectMemberSchema,
  statusSchema,
  toDay,
  updateProjectSchema,
  updateStatusSchema,
  confirmNameSchema,
  type StatusCategory,
} from "@collabspace/shared";
import type { Tx } from "@collabspace/database";
import { Router } from "express";
import { z } from "zod";
import { accessibleProjects, audit, authorize, projectAccess } from "../lib/access";
import { db } from "../lib/core";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { activity, emit } from "../lib/events";
import { asDate, body, ok, param } from "../lib/http";
import { notify } from "../lib/notify";
import { storage } from "../lib/storage";
import { accessChanged } from "../realtime/access-bus";
import { applyTemplate, savedTemplate } from "./templates";

type Template = "kanban" | "software" | "marketing";
export const TEMPLATES: Record<Template, [string, StatusCategory, string][]> = {
  kanban: [
    ["To do", "TODO", "#8b8f98"],
    ["In progress", "IN_PROGRESS", "#d97706"],
    ["Done", "DONE", "#15803d"],
  ],
  software: [
    ["Backlog", "BACKLOG", "#8b8f98"],
    ["Ready", "TODO", "#64748b"],
    ["In progress", "IN_PROGRESS", "#d97706"],
    ["In review", "IN_PROGRESS", "#0e7490"],
    ["Done", "DONE", "#15803d"],
    ["Cancelled", "CANCELLED", "#9f1239"],
  ],
  marketing: [
    ["Ideas", "BACKLOG", "#8b8f98"],
    ["Drafting", "IN_PROGRESS", "#d97706"],
    ["Approval", "IN_PROGRESS", "#0e7490"],
    ["Scheduled", "TODO", "#64748b"],
    ["Published", "DONE", "#15803d"],
  ],
};

export async function createProject(
  tx: Tx,
  workspaceId: string,
  userId: string,
  input: z.output<typeof createProjectSchema>,
) {
  if (await tx.project.findUnique({ where: { workspaceId_key: { workspaceId, key: input.key } } }))
    throw conflict(`The key ${input.key} is already used in this workspace`, undefined, "KEY_TAKEN");
  const { template, templateId, ...data } = input;
  const saved = templateId ? await savedTemplate(tx, workspaceId, templateId) : null;
  const columns = saved?.statuses ?? TEMPLATES[template].map(([name, category, color]) => ({ name, category, color }));
  const project = await tx.project.create({
    data: {
      ...data,
      workspaceId,
      ownerId: userId,
      members: { create: { userId, role: "LEAD" } },
      statuses: { create: columns.map((c, position) => ({ ...c, position })) },
    },
  });
  await activity(tx, {
    workspaceId,
    actorId: userId,
    projectId: project.id,
    verb: "project.created",
    detail: { name: project.name },
  });
  await emit(tx, {
    workspaceId,
    projectId: project.id,
    type: "project.created",
    entityId: project.id,
    actorId: userId,
  });
  if (saved) await applyTemplate(tx, { workspaceId, projectId: project.id, actorId: userId }, saved);
  return project;
}

export const projectRouter = Router({ mergeParams: true });

projectRouter.get("/projects", async (req, res) => {
  const ctx = req.ws!;
  const access = await accessibleProjects(ctx);
  const ids = [...access.keys()];
  const [projects, counts, statuses] = await Promise.all([
    db.project.findMany({
      where: { id: { in: ids } },
      include: { favorites: { where: { userId: ctx.userId } } },
      orderBy: { name: "asc" },
    }),
    db.task.groupBy({
      by: ["projectId", "statusId"],
      where: { projectId: { in: ids }, deletedAt: null },
      _count: true,
    }),
    db.status.findMany({ where: { projectId: { in: ids } }, select: { id: true, category: true } }),
  ]);
  const category = new Map(statuses.map((s) => [s.id, s.category]));
  ok(
    res,
    projects.map((p) => {
      const mine = counts.filter((c) => c.projectId === p.id && category.get(c.statusId) !== "CANCELLED");
      return {
        id: p.id,
        key: p.key,
        name: p.name,
        description: p.description,
        color: p.color,
        icon: p.icon,
        isPrivate: p.isPrivate,
        state: p.state,
        priority: p.priority,
        ownerId: p.ownerId,
        version: p.version,
        archived: !!p.archivedAt,
        startDate: p.startDate && toDay(p.startDate),
        targetDate: p.targetDate && toDay(p.targetDate),
        favorite: p.favorites.length > 0,
        role: access.get(p.id),
        taskCount: mine.reduce((sum, c) => sum + c._count, 0),
        doneCount: mine.filter((c) => category.get(c.statusId) === "DONE").reduce((sum, c) => sum + c._count, 0),
      };
    }),
  );
});

projectRouter.post("/projects", async (req, res) => {
  const ctx = authorize(req, "project:create");
  const input = body(req, createProjectSchema);
  if ((await db.project.count({ where: { workspaceId: ctx.workspaceId } })) >= 100)
    throw forbidden("A workspace holds at most 100 projects");
  const project = await db.$transaction((tx) => createProject(tx, ctx.workspaceId, ctx.userId, input), {
    timeout: 60_000, // a template may bring a hundred starter tasks
  });
  accessChanged(ctx.workspaceId);
  ok(res, { id: project.id }, 201);
});

projectRouter.get("/projects/:projectId", async (req, res) => {
  const { project, role } = await projectAccess(req.ws!, param(req, "projectId"), "project:view");
  const [statuses, milestones, members, sprints, fields] = await Promise.all([
    db.status.findMany({ where: { projectId: project.id }, orderBy: { position: "asc" } }),
    db.milestone.findMany({ where: { projectId: project.id }, orderBy: { dueDate: "asc" } }),
    db.projectMember.findMany({ where: { projectId: project.id } }),
    db.sprint.findMany({ where: { projectId: project.id }, orderBy: { startDate: "desc" } }),
    db.customField.findMany({ where: { projectId: project.id }, orderBy: { position: "asc" } }),
  ]);
  const { members: _mine, taskCounter: _n, workspaceId: _w, ...rest } = project;
  ok(res, {
    ...rest,
    role,
    startDate: project.startDate && toDay(project.startDate),
    targetDate: project.targetDate && toDay(project.targetDate),
    statuses,
    fields: fields.map(({ projectId: _p, ...f }) => f),
    milestones: milestones.map((m) => ({ ...m, dueDate: toDay(m.dueDate) })),
    members: members.map((m) => ({ userId: m.userId, role: m.role })),
    sprints: sprints.map(({ snapshot: _s, ...s }) => ({
      ...s,
      startDate: toDay(s.startDate),
      endDate: toDay(s.endDate),
    })),
  });
});

projectRouter.patch("/projects/:projectId", async (req, res) => {
  const ctx = req.ws!;
  const { project } = await projectAccess(ctx, param(req, "projectId"), "project:update");
  const { version, startDate, targetDate, ...data } = body(req, updateProjectSchema);
  if (
    data.ownerId &&
    !(await db.membership.findUnique({
      where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId: data.ownerId } },
    }))
  )
    throw badRequest("The owner must be a workspace member");
  await db.$transaction(async (tx) => {
    const { count } = await tx.project.updateMany({
      where: { id: project.id, version },
      data: { ...data, startDate: asDate(startDate), targetDate: asDate(targetDate), version: { increment: 1 } },
    });
    if (!count) throw conflict("Someone else changed this project", undefined, "VERSION_CONFLICT");
    // Before/after pairs form the project's configuration history.
    const changes = Object.fromEntries(
      Object.entries({ ...data, startDate, targetDate })
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => {
          const old = project[k as keyof typeof project];
          return [k, [old instanceof Date ? toDay(old) : old, v]];
        })
        .filter(([, pair]) => (pair as unknown[])[0] !== (pair as unknown[])[1]),
    );
    await activity(tx, {
      workspaceId: ctx.workspaceId,
      actorId: ctx.userId,
      projectId: project.id,
      verb: "project.updated",
      detail: { name: data.name ?? project.name, changes } as never,
    });
    await emit(tx, {
      workspaceId: ctx.workspaceId,
      projectId: project.id,
      type: "project.updated",
      entityId: project.id,
      actorId: ctx.userId,
    });
  });
  if (data.isPrivate !== undefined && data.isPrivate !== project.isPrivate) {
    await audit(req, "project.visibility_changed", `${project.id}:${data.isPrivate ? "private" : "workspace"}`);
    accessChanged(ctx.workspaceId);
  }
  ok(res, { saved: true });
});

projectRouter.post("/projects/:projectId/archive", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:delete");
  await db.project.update({ where: { id: project.id }, data: { archivedAt: project.archivedAt ? null : new Date() } });
  await audit(req, project.archivedAt ? "project.unarchived" : "project.archived", project.id);
  ok(res, { archived: !project.archivedAt });
});

projectRouter.delete("/projects/:projectId", async (req, res) => {
  const ctx = req.ws!;
  const { project } = await projectAccess(ctx, param(req, "projectId"), "project:delete");
  if (body(req, confirmNameSchema).confirm !== project.name)
    throw badRequest("Type the project name exactly to confirm");
  // Task and project files; uploads carry the project id but have no foreign key.
  const files = await db.attachment.findMany({ where: { projectId: project.id } });
  await db.$transaction([
    db.attachment.deleteMany({ where: { projectId: project.id } }),
    db.task.deleteMany({ where: { projectId: project.id } }),
    db.shareLink.deleteMany({ where: { projectId: project.id } }),
    db.integration.deleteMany({ where: { projectId: project.id } }),
    db.activityEvent.deleteMany({ where: { projectId: project.id } }),
    db.document.updateMany({ where: { projectId: project.id }, data: { deletedAt: new Date() } }),
    db.channel.deleteMany({ where: { projectId: project.id } }),
    db.project.delete({ where: { id: project.id } }),
  ]);
  for (const file of files) await storage.remove(file.storageKey);
  await audit(req, "project.deleted", project.name);
  await db.$transaction((tx) =>
    emit(tx, { workspaceId: ctx.workspaceId, type: "project.deleted", entityId: project.id, actorId: ctx.userId }),
  );
  accessChanged(ctx.workspaceId);
  ok(res, { deleted: true });
});

projectRouter.post("/projects/:projectId/duplicate", async (req, res) => {
  const ctx = authorize(req, "project:create");
  const { project } = await projectAccess(ctx, param(req, "projectId"), "project:update");
  const { key, name } = body(
    req,
    z.strictObject({ key: createProjectSchema.shape.key, name: createProjectSchema.shape.name }),
  );
  const copy = await db.$transaction(async (tx) => {
    const created = await createProject(tx, ctx.workspaceId, ctx.userId, {
      key,
      name,
      description: project.description,
      color: project.color,
      icon: project.icon,
      isPrivate: project.isPrivate,
      template: "kanban",
    });
    // Replace the template columns with the source project's workflow.
    const statuses = await tx.status.findMany({ where: { projectId: project.id } });
    await tx.status.deleteMany({ where: { projectId: created.id } });
    await tx.status.createMany({
      data: statuses.map(({ id: _id, projectId: _p, ...s }) => ({ ...s, projectId: created.id })),
    });
    const fields = await tx.customField.findMany({ where: { projectId: project.id } });
    await tx.customField.createMany({
      data: fields.map(({ id: _id, projectId: _p, ...f }) => ({ ...f, projectId: created.id })),
    });
    return created;
  });
  accessChanged(ctx.workspaceId);
  ok(res, { id: copy.id }, 201);
});

projectRouter.put("/projects/:projectId/favorite", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:view");
  const { favorite } = body(req, z.strictObject({ favorite: z.boolean() }));
  const key = { projectId: project.id, userId: req.ws!.userId };
  if (favorite) await db.projectFavorite.createMany({ data: [key], skipDuplicates: true });
  else await db.projectFavorite.deleteMany({ where: key });
  ok(res, { favorite });
});

projectRouter.put("/projects/:projectId/members", async (req, res) => {
  const ctx = req.ws!;
  const { project } = await projectAccess(ctx, param(req, "projectId"), "project:members");
  const { userId, role } = body(req, projectMemberSchema);
  const member = await db.membership.findUnique({
    where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId } },
  });
  if (!member) throw badRequest("That person is not in this workspace");
  if (member.role === "GUEST" && role === "LEAD") throw badRequest("Guests cannot lead projects");
  await db.$transaction(async (tx) => {
    await tx.projectMember.upsert({
      where: { projectId_userId: { projectId: project.id, userId } },
      create: { projectId: project.id, userId, role },
      update: { role },
    });
    await notify(tx, {
      workspaceId: ctx.workspaceId,
      userIds: [userId],
      actorId: ctx.userId,
      kind: "assignment",
      title: `You were added to ${project.name}`,
      link: `/w/${ctx.workspaceId}/p/${project.id}`,
      dedupeKey: `project:${project.id}:${role}`,
    });
    await emit(tx, {
      workspaceId: ctx.workspaceId,
      projectId: project.id,
      type: "project.updated",
      entityId: project.id,
      actorId: ctx.userId,
    });
  });
  await audit(req, "project.member_set", `${project.id}:${userId}:${role}`);
  accessChanged(ctx.workspaceId);
  ok(res, { saved: true });
});

projectRouter.delete("/projects/:projectId/members/:userId", async (req, res) => {
  const ctx = req.ws!;
  const { project } = await projectAccess(ctx, param(req, "projectId"), "project:members");
  const userId = param(req, "userId");
  const { count } = await db.projectMember.deleteMany({ where: { projectId: project.id, userId } });
  if (!count) throw notFound("Member");
  await audit(req, "project.member_removed", `${project.id}:${userId}`);
  accessChanged(ctx.workspaceId);
  ok(res, { removed: true });
});

// ---- custom task fields ----

projectRouter.post("/projects/:projectId/fields", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:update");
  const input = body(req, customFieldSchema);
  const existing = await db.customField.findMany({ where: { projectId: project.id } });
  if (existing.length >= 20) throw badRequest("A project holds at most 20 custom fields");
  if (existing.some((f) => f.name.toLowerCase() === input.name.toLowerCase()))
    throw conflict("This project already has a field with that name");
  await db.customField.create({
    data: {
      ...input,
      options: input.type === "SELECT" ? [...new Set(input.options)] : [],
      projectId: project.id,
      position: Math.max(-1, ...existing.map((f) => f.position)) + 1,
    },
  });
  await changed(req.ws!, project.id);
  ok(res, { added: true }, 201);
});

projectRouter.delete("/projects/:projectId/fields/:fieldId", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:update");
  const fieldId = param(req, "fieldId");
  const { count } = await db.customField.deleteMany({ where: { id: fieldId, projectId: project.id } });
  if (!count) throw notFound("Field");
  await db.$executeRaw`UPDATE "Task" SET "fields" = "fields" - ${fieldId} WHERE "projectId" = ${project.id}`;
  await changed(req.ws!, project.id);
  ok(res, { deleted: true });
});

// ---- workflow columns, milestones, labels ----

const changed = (ctx: { workspaceId: string; userId: string }, projectId: string) =>
  db.$transaction((tx) =>
    emit(tx, {
      workspaceId: ctx.workspaceId,
      projectId,
      type: "project.updated",
      entityId: projectId,
      actorId: ctx.userId,
    }),
  );

projectRouter.post("/projects/:projectId/statuses", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:update");
  const input = body(req, statusSchema);
  const count = await db.status.count({ where: { projectId: project.id } });
  if (count >= 20) throw badRequest("A workflow holds at most 20 columns");
  await db.status.create({ data: { ...input, projectId: project.id, position: count } });
  await changed(req.ws!, project.id);
  ok(res, { added: true }, 201);
});

projectRouter.patch("/projects/:projectId/statuses/:statusId", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:update");
  const { position, ...data } = body(req, updateStatusSchema);
  await db.$transaction(async (tx) => {
    const all = await tx.status.findMany({ where: { projectId: project.id }, orderBy: { position: "asc" } });
    const index = all.findIndex((s) => s.id === param(req, "statusId"));
    if (index === -1) throw notFound("Column");
    await tx.status.update({ where: { id: all[index]!.id }, data });
    if (position !== undefined) {
      const [moved] = all.splice(index, 1);
      all.splice(position, 0, moved!);
      for (const [i, s] of all.entries()) await tx.status.update({ where: { id: s.id }, data: { position: i } });
    }
  });
  await changed(req.ws!, project.id);
  ok(res, { saved: true });
});

projectRouter.delete("/projects/:projectId/statuses/:statusId", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:update");
  const statusId = param(req, "statusId");
  const others = await db.status.findMany({
    where: { projectId: project.id, id: { not: statusId } },
    orderBy: { position: "asc" },
  });
  if (!others.length) throw badRequest("A project needs at least one column");
  await db.$transaction(async (tx) => {
    const status = await tx.status.findFirst({ where: { id: statusId, projectId: project.id } });
    if (!status) throw notFound("Column");
    const fallback = others.find((s) => s.category === status.category) ?? others[0]!;
    await tx.task.updateMany({ where: { statusId }, data: { statusId: fallback.id, version: { increment: 1 } } });
    await tx.status.delete({ where: { id: statusId } });
  });
  await changed(req.ws!, project.id);
  ok(res, { deleted: true });
});

projectRouter.post("/projects/:projectId/milestones", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:update");
  const input = body(req, milestoneSchema);
  await db.milestone.create({ data: { ...input, dueDate: asDate(input.dueDate)!, projectId: project.id } });
  await changed(req.ws!, project.id);
  ok(res, { added: true }, 201);
});

projectRouter.patch("/projects/:projectId/milestones/:milestoneId", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:update");
  const input = body(req, milestoneSchema.partial());
  const { count } = await db.milestone.updateMany({
    where: { id: param(req, "milestoneId"), projectId: project.id },
    data: { ...input, dueDate: asDate(input.dueDate) ?? undefined },
  });
  if (!count) throw notFound("Milestone");
  await changed(req.ws!, project.id);
  ok(res, { saved: true });
});

projectRouter.delete("/projects/:projectId/milestones/:milestoneId", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:update");
  await db.milestone.deleteMany({ where: { id: param(req, "milestoneId"), projectId: project.id } });
  await changed(req.ws!, project.id);
  ok(res, { deleted: true });
});

projectRouter.get("/labels", async (req, res) => {
  ok(res, await db.label.findMany({ where: { workspaceId: req.ws!.workspaceId }, orderBy: { name: "asc" } }));
});

projectRouter.post("/labels", async (req, res) => {
  const ctx = authorize(req, "project:create");
  const input = body(req, labelSchema);
  const label = await db.label.upsert({
    where: { workspaceId_name: { workspaceId: ctx.workspaceId, name: input.name } },
    create: { ...input, workspaceId: ctx.workspaceId },
    update: {},
  });
  ok(res, label, 201);
});
