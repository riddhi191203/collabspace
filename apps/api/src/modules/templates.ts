import type { Tx } from "@collabspace/database";
import { can, FIELD_TYPES, PRIORITIES, saveTemplateSchema, STATUS_CATEGORIES } from "@collabspace/shared";
import { Router } from "express";
import { z } from "zod";
import { authorize, projectAccess } from "../lib/access";
import { db } from "../lib/core";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { body, ok, param } from "../lib/http";
import { createTask } from "./task-service";

const MAX_TEMPLATES = 30;
const MAX_TASKS = 100;

const contentSchema = z.object({
  statuses: z.array(z.object({ name: z.string(), category: z.enum(STATUS_CATEGORIES), color: z.string() })).min(1),
  fields: z.array(z.object({ name: z.string(), type: z.enum(FIELD_TYPES), options: z.array(z.string()) })),
  tasks: z.array(
    z.object({
      title: z.string(),
      description: z.string(),
      priority: z.enum(PRIORITIES),
      estimateHours: z.number().nullable(),
      storyPoints: z.number().nullable(),
      /** Index into `statuses`, and values keyed by field name: ids differ in every new project. */
      status: z.number(),
      values: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
    }),
  ),
});
type Content = z.infer<typeof contentSchema>;

export async function savedTemplate(tx: Tx, workspaceId: string, id: string): Promise<Content> {
  const template = await tx.projectTemplate.findFirst({ where: { id, workspaceId } });
  if (!template) throw notFound("Template");
  return contentSchema.parse(template.content);
}

/** Adds a template's fields and starter tasks to a project that already has its columns. */
export async function applyTemplate(
  tx: Tx,
  at: { workspaceId: string; projectId: string; actorId: string },
  content: Content,
) {
  const { projectId } = at;
  await tx.customField.createMany({ data: content.fields.map((f, position) => ({ ...f, projectId, position })) });
  const fields = await tx.customField.findMany({ where: { projectId } });
  const statuses = await tx.status.findMany({ where: { projectId }, orderBy: { position: "asc" } });
  const idOf = new Map(fields.map((f) => [f.name, f.id]));
  for (const { status, values, ...task } of content.tasks)
    await createTask(tx, {
      ...at,
      input: {
        ...task,
        statusId: statuses[status]?.id,
        fields: Object.fromEntries(Object.entries(values).map(([name, value]) => [idOf.get(name)!, value])),
      },
    });
}

export const templateRouter = Router({ mergeParams: true });

templateRouter.get("/templates", async (req, res) => {
  const ctx = authorize(req, "project:create");
  const rows = await db.projectTemplate.findMany({
    where: { workspaceId: ctx.workspaceId },
    orderBy: { name: "asc" },
  });
  ok(
    res,
    rows.map((row) => {
      const content = contentSchema.parse(row.content);
      return {
        id: row.id,
        name: row.name,
        columns: content.statuses.length,
        fields: content.fields.length,
        tasks: content.tasks.length,
        canDelete: row.createdById === ctx.userId || can(ctx.role, "workspace:update"),
      };
    }),
  );
});

templateRouter.post("/projects/:projectId/template", async (req, res) => {
  const ctx = authorize(req, "project:create");
  const { project } = await projectAccess(ctx, param(req, "projectId"), "project:update");
  const { name, includeTasks } = body(req, saveTemplateSchema);
  const where = { workspaceId: ctx.workspaceId };
  if ((await db.projectTemplate.count({ where })) >= MAX_TEMPLATES)
    throw badRequest(`A workspace holds at most ${MAX_TEMPLATES} templates`);
  if (await db.projectTemplate.findUnique({ where: { workspaceId_name: { ...where, name } } }))
    throw conflict("A template with that name already exists");
  const [statuses, fields, tasks] = await Promise.all([
    db.status.findMany({ where: { projectId: project.id }, orderBy: { position: "asc" } }),
    db.customField.findMany({ where: { projectId: project.id }, orderBy: { position: "asc" } }),
    includeTasks
      ? db.task.findMany({
          where: { projectId: project.id, deletedAt: null },
          orderBy: [{ position: "asc" }, { id: "asc" }],
          take: MAX_TASKS,
        })
      : [],
  ]);
  const column = new Map(statuses.map((s, i) => [s.id, i]));
  const nameOf = new Map(fields.map((f) => [f.id, f.name]));
  const content = contentSchema.parse({
    statuses,
    fields,
    // Dates, people and sprints belong to the original; only the shape of the work is kept.
    tasks: tasks.map((t) => ({
      ...t,
      status: column.get(t.statusId),
      values: Object.fromEntries(
        Object.entries(t.fields as object).flatMap(([id, v]) => (nameOf.has(id) ? [[nameOf.get(id)!, v]] : [])),
      ),
    })),
  });
  const created = await db.projectTemplate.create({
    data: { ...where, name, content, createdById: ctx.userId },
  });
  ok(res, { id: created.id }, 201);
});

templateRouter.delete("/templates/:templateId", async (req, res) => {
  const ctx = authorize(req, "project:create");
  const template = await db.projectTemplate.findFirst({
    where: { id: param(req, "templateId"), workspaceId: ctx.workspaceId },
  });
  if (!template) throw notFound("Template");
  if (template.createdById !== ctx.userId && !can(ctx.role, "workspace:update")) throw forbidden();
  await db.projectTemplate.delete({ where: { id: template.id } });
  ok(res, { deleted: true });
});
