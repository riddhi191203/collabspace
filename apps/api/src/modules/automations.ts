import {
  actionSchema,
  automationSchema,
  conditionSchema,
  evaluateConditions,
  MAX_AUTOMATION_DEPTH,
  type Action,
  type AutomationInput,
  type AutomationTaskFacts,
  type Condition,
} from "@collabspace/shared";
import type { AutomationRule, Tx } from "@collabspace/database";
import { Router } from "express";
import { z } from "zod";
import { accessibleProjects, authorize, membershipOf, projectAudience } from "../lib/access";
import { db } from "../lib/core";
import { badRequest, notFound } from "../lib/errors";
import { emit } from "../lib/events";
import { body, ok, param } from "../lib/http";
import { registerJob } from "../lib/jobs";
import { notify } from "../lib/notify";
import { createTask, readTask, updateTask } from "./task-service";

const HOURLY_LIMIT = 100;

interface AutomationJob {
  workspaceId: string;
  taskId: string;
  trigger: string;
  eventKey: string;
  depth: number;
}

async function facts(taskId: string): Promise<AutomationTaskFacts> {
  const t = await db.task.findUniqueOrThrow({ where: { id: taskId }, include: { labels: true, assignees: true } });
  return {
    priority: t.priority,
    projectId: t.projectId,
    statusId: t.statusId,
    labelIds: t.labels.map((l) => l.labelId),
    assigneeIds: t.assignees.map((a) => a.userId),
  };
}

async function runAction(
  tx: Tx,
  rule: AutomationRule,
  taskId: string,
  action: Action,
  depth: number,
  eventKey: string,
) {
  const task = await readTask(tx, taskId);
  const workspaceId = rule.workspaceId;
  const apply = (patch: object) =>
    updateTask(tx, {
      workspaceId,
      taskId,
      actorId: null,
      depth: depth + 1,
      patch: { ...patch, version: task.version, reason: `Automation: ${rule.name}` },
    });
  switch (action.type) {
    case "assign":
      return apply({ assigneeIds: [...new Set([...task.assigneeIds, action.userId])] });
    case "set_status":
      return task.statusId === action.statusId ? null : apply({ statusId: action.statusId });
    case "add_label":
      return apply({ labelIds: [...new Set([...task.labelIds, action.labelId])] });
    case "set_priority":
      return task.priority === action.priority ? null : apply({ priority: action.priority });
    case "create_subtask":
      return createTask(tx, {
        workspaceId,
        projectId: task.projectId,
        actorId: null,
        depth: depth + 1,
        input: { title: action.title, parentId: taskId },
      });
    case "create_followup":
      return createTask(tx, {
        workspaceId,
        projectId: task.projectId,
        actorId: null,
        depth: depth + 1,
        input: { title: action.title },
      });
    case "notify": {
      const audience = await projectAudience(workspaceId, task.projectId);
      if (!audience.has(action.userId)) throw new Error("Recipient no longer has access to the project");
      return notify(tx, {
        workspaceId,
        userIds: [action.userId],
        actorId: null,
        kind: "status",
        title: action.message,
        link: `/w/${workspaceId}/p/${task.projectId}?task=${taskId}`,
        dedupeKey: `auto:${rule.id}:${eventKey}`,
      });
    }
    case "comment":
      await tx.comment.create({ data: { workspaceId, taskId, body: action.body, system: true } });
      return emit(tx, { workspaceId, projectId: task.projectId, type: "comment.created", entityId: taskId });
  }
}

registerJob<AutomationJob>("automation", async (job) => {
  if (job.depth >= MAX_AUTOMATION_DEPTH) return; // loop prevention
  const task = await db.task.findFirst({ where: { id: job.taskId, workspaceId: job.workspaceId, deletedAt: null } });
  if (!task) return;
  const rules = await db.automationRule.findMany({
    where: {
      workspaceId: job.workspaceId,
      trigger: job.trigger,
      enabled: true,
      OR: [{ projectId: null }, { projectId: task.projectId }],
    },
    orderBy: { createdAt: "asc" },
  });
  for (const rule of rules) {
    // A rule only acts with the authority of someone who still holds it.
    const author = await membershipOf(rule.createdById, job.workspaceId);
    if (!author || !["OWNER", "ADMIN"].includes(author.role)) continue;
    const conditions = z.array(conditionSchema).parse(rule.conditions);
    if (!evaluateConditions(conditions, await facts(task.id))) continue;
    const recent = await db.automationExecution.count({
      where: { ruleId: rule.id, createdAt: { gt: new Date(Date.now() - 3_600_000) } },
    });
    if (recent >= HOURLY_LIMIT) continue;
    // Unique (rule, event) makes a retried job a no-op.
    const claimed = await db.automationExecution.createMany({
      data: [{ ruleId: rule.id, taskId: task.id, eventKey: job.eventKey, status: "RUNNING" }],
      skipDuplicates: true,
    });
    if (!claimed.count) continue;
    const where = { ruleId_eventKey: { ruleId: rule.id, eventKey: job.eventKey } };
    try {
      const actions = z.array(actionSchema).parse(rule.actions);
      await db.$transaction(
        async (tx) => {
          for (const action of actions) await runAction(tx, rule, task.id, action, job.depth, job.eventKey);
        },
        { timeout: 20_000 },
      );
      await db.automationExecution.update({
        where,
        data: { status: "SUCCESS", detail: `${actions.length} action(s) applied` },
      });
    } catch (err) {
      await db.automationExecution.update({
        where,
        data: { status: "FAILED", detail: (err instanceof Error ? err.message : String(err)).slice(0, 300) },
      });
    }
  }
});

/** Every id in a rule must belong to the rule's own workspace. */
async function checkRule(workspaceId: string, input: AutomationInput) {
  if (input.projectId && !(await db.project.findFirst({ where: { id: input.projectId, workspaceId } })))
    throw badRequest("Unknown project");
  for (const item of [...input.conditions, ...input.actions] as (Condition | Action)[]) {
    const userId = "userId" in item ? item.userId : "field" in item && item.field === "assignee" ? item.value : null;
    const statusId =
      "statusId" in item ? item.statusId : "field" in item && item.field === "status" ? item.value : null;
    const labelId = "labelId" in item ? item.labelId : "field" in item && item.field === "label" ? item.value : null;
    const projectId = "field" in item && item.field === "project" ? item.value : null;
    if (userId && !(await membershipOf(userId, workspaceId))) throw badRequest("Unknown member in rule");
    if (statusId) {
      if (!(await db.status.findFirst({ where: { id: statusId, project: { workspaceId } } })))
        throw badRequest("Unknown status in rule");
      if ("type" in item && !input.projectId) throw badRequest("Choose a project for rules that change status");
    }
    if (labelId && !(await db.label.findFirst({ where: { id: labelId, workspaceId } })))
      throw badRequest("Unknown label in rule");
    if (projectId && !(await db.project.findFirst({ where: { id: projectId, workspaceId } })))
      throw badRequest("Unknown project in rule");
  }
}

export const automationRouter = Router({ mergeParams: true });

const ruleOf = async (workspaceId: string, id: string) => {
  const rule = await db.automationRule.findFirst({ where: { id, workspaceId } });
  if (!rule) throw notFound("Rule");
  return rule;
};

automationRouter.get("/automations", async (req, res) => {
  const { workspaceId } = authorize(req, "automation:manage");
  const rules = await db.automationRule.findMany({
    where: { workspaceId },
    include: { executions: { orderBy: { createdAt: "desc" }, take: 15 } },
    orderBy: { createdAt: "desc" },
  });
  ok(res, rules);
});

automationRouter.post("/automations", async (req, res) => {
  const ctx = authorize(req, "automation:manage");
  const input = body(req, automationSchema);
  await checkRule(ctx.workspaceId, input);
  if ((await db.automationRule.count({ where: { workspaceId: ctx.workspaceId } })) >= 50)
    throw badRequest("A workspace holds at most 50 rules");
  const rule = await db.automationRule.create({
    data: { ...input, workspaceId: ctx.workspaceId, createdById: ctx.userId },
  });
  ok(res, { id: rule.id }, 201);
});

automationRouter.put("/automations/:ruleId", async (req, res) => {
  const ctx = authorize(req, "automation:manage");
  const rule = await ruleOf(ctx.workspaceId, param(req, "ruleId"));
  const input = body(req, automationSchema);
  await checkRule(ctx.workspaceId, input);
  await db.automationRule.update({ where: { id: rule.id }, data: { ...input, createdById: ctx.userId } });
  ok(res, { saved: true });
});

automationRouter.delete("/automations/:ruleId", async (req, res) => {
  const ctx = authorize(req, "automation:manage");
  const rule = await ruleOf(ctx.workspaceId, param(req, "ruleId"));
  await db.automationRule.delete({ where: { id: rule.id } });
  ok(res, { deleted: true });
});

/** Shows which existing tasks currently satisfy the conditions. Changes nothing. */
automationRouter.post("/automations-preview", async (req, res) => {
  const ctx = authorize(req, "automation:manage");
  const input = body(req, automationSchema);
  await checkRule(ctx.workspaceId, input);
  const projects = [...(await accessibleProjects(ctx)).keys()];
  const tasks = await db.task.findMany({
    where: { workspaceId: ctx.workspaceId, projectId: input.projectId ?? { in: projects }, deletedAt: null },
    include: { labels: true, assignees: true, project: { select: { key: true } } },
    orderBy: { updatedAt: "desc" },
    take: 500,
  });
  const matches = tasks.filter((t) =>
    evaluateConditions(input.conditions, {
      priority: t.priority,
      projectId: t.projectId,
      statusId: t.statusId,
      labelIds: t.labels.map((l) => l.labelId),
      assigneeIds: t.assignees.map((a) => a.userId),
    }),
  );
  ok(res, {
    checked: tasks.length,
    total: matches.length,
    sample: matches.slice(0, 10).map((t) => ({ key: `${t.project.key}-${t.number}`, title: t.title })),
  });
});
