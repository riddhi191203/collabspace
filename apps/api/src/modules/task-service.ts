import { Prisma, type Tx } from "@collabspace/database";
import { addInterval, toDay, type FieldValue, type TaskPatch } from "@collabspace/shared";
import { projectAudience } from "../lib/access";
import { badRequest, conflict, notFound } from "../lib/errors";
import { activity, emit } from "../lib/events";
import { asDate } from "../lib/http";
import { enqueue } from "../lib/jobs";
import { notify } from "../lib/notify";

export const POSITION_GAP = 1024;

export const taskInclude = {
  project: { select: { key: true } },
  status: { select: { category: true } },
  assignees: { select: { userId: true } },
  labels: { select: { labelId: true } },
  checklist: { select: { done: true } },
  subtasks: { where: { deletedAt: null }, select: { status: { select: { category: true } } } },
  blockedBy: {
    where: { type: "BLOCKS" },
    select: { fromId: true, from: { select: { deletedAt: true, status: { select: { category: true } } } } },
  },
  _count: { select: { comments: true } },
} satisfies Prisma.TaskInclude;
type TaskRow = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

const day = (d: Date | null) => (d ? toDay(d) : null);
const closed = (category: string) => category === "DONE" || category === "CANCELLED";

export function toTaskDto(t: TaskRow) {
  return {
    id: t.id,
    projectId: t.projectId,
    key: `${t.project.key}-${t.number}`,
    title: t.title,
    description: t.description,
    statusId: t.statusId,
    category: t.status.category,
    priority: t.priority,
    position: t.position,
    assigneeIds: t.assignees.map((a) => a.userId),
    labelIds: t.labels.map((l) => l.labelId),
    startDate: day(t.startDate),
    dueDate: day(t.dueDate),
    estimateHours: t.estimateHours,
    storyPoints: t.storyPoints,
    sprintId: t.sprintId,
    milestoneId: t.milestoneId,
    parentId: t.parentId,
    recurrence: t.recurrence,
    fields: t.fields as Record<string, FieldValue>,
    version: t.version,
    completedAt: t.completedAt,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    subtaskCount: t.subtasks.length,
    subtaskDone: t.subtasks.filter((s) => s.status.category === "DONE").length,
    checklistCount: t.checklist.length,
    checklistDone: t.checklist.filter((c) => c.done).length,
    commentCount: t._count.comments,
    blocked: t.blockedBy.some((d) => !d.from.deletedAt && !closed(d.from.status.category)),
  };
}
export type TaskDto = ReturnType<typeof toTaskDto>;

export const readTask = async (tx: Tx, id: string) =>
  toTaskDto(await tx.task.findUniqueOrThrow({ where: { id }, include: taskInclude }));

const taskLink = (workspaceId: string, projectId: string, taskId: string) =>
  `/w/${workspaceId}/p/${projectId}?task=${taskId}`;

async function queueAutomation(
  tx: Tx,
  workspaceId: string,
  taskId: string,
  trigger: string,
  version: number,
  depth: number,
) {
  await enqueue(tx, "automation", { workspaceId, taskId, trigger, eventKey: `${trigger}:${taskId}:${version}`, depth });
}

async function snapshot(tx: Tx, taskId: string, authorId: string | null, reason?: string) {
  const { version, ...t } = await readTask(tx, taskId);
  const data = {
    title: t.title,
    description: t.description,
    statusId: t.statusId,
    priority: t.priority,
    assigneeIds: t.assigneeIds,
    labelIds: t.labelIds,
    startDate: t.startDate,
    dueDate: t.dueDate,
    estimateHours: t.estimateHours,
    storyPoints: t.storyPoints,
    sprintId: t.sprintId,
    milestoneId: t.milestoneId,
    parentId: t.parentId,
    fields: t.fields,
  };
  await tx.taskVersion.create({ data: { taskId, version, authorId, reason, snapshot: data } });
  // Bounded history to respect free-tier storage.
  await tx.taskVersion.deleteMany({ where: { taskId, version: { lte: version - 50 } } });
}

function fits(field: { type: string; options: string[] }, value: FieldValue) {
  if (field.type === "NUMBER") return typeof value === "number" && Number.isFinite(value);
  if (field.type === "CHECKBOX") return typeof value === "boolean";
  if (typeof value !== "string") return false;
  if (field.type === "SELECT") return field.options.includes(value);
  if (field.type === "DATE") return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
  return true;
}

/** Applies a partial change to stored field values; null removes one. */
const mergeFields = (current: Record<string, FieldValue>, patch: Record<string, FieldValue | null>) =>
  Object.fromEntries(Object.entries({ ...current, ...patch }).filter((e): e is [string, FieldValue] => e[1] !== null));

/** Every referenced id must belong to this workspace and project. */
async function checkRefs(
  tx: Tx,
  workspaceId: string,
  projectId: string,
  patch: Omit<TaskPatch, "version">,
  taskId?: string,
) {
  if (patch.statusId && !(await tx.status.findFirst({ where: { id: patch.statusId, projectId } })))
    throw badRequest("That status does not belong to this project");
  if (patch.assigneeIds?.length) {
    const audience = await projectAudience(workspaceId, projectId);
    if (patch.assigneeIds.some((id) => !audience.has(id)))
      throw badRequest("Assignees must have access to the project");
  }
  if (patch.labelIds?.length) {
    const count = await tx.label.count({ where: { workspaceId, id: { in: patch.labelIds } } });
    if (count !== new Set(patch.labelIds).size) throw badRequest("Unknown label");
  }
  if (patch.sprintId && !(await tx.sprint.findFirst({ where: { id: patch.sprintId, projectId, completedAt: null } })))
    throw badRequest("That sprint is not open in this project");
  if (patch.milestoneId && !(await tx.milestone.findFirst({ where: { id: patch.milestoneId, projectId } })))
    throw badRequest("That milestone does not belong to this project");
  if (patch.fields) {
    const defined = new Map((await tx.customField.findMany({ where: { projectId } })).map((f) => [f.id, f]));
    for (const [key, value] of Object.entries(patch.fields)) {
      const field = defined.get(key);
      if (!field) throw badRequest("That field does not belong to this project");
      if (value !== null && !fits(field, value)) throw badRequest(`“${value}” is not a valid ${field.name}`);
    }
  }
  if (patch.parentId) {
    // Walk up from the proposed parent: meeting ourselves means a cycle.
    let cursor: string | null = patch.parentId;
    for (let depth = 0; cursor; depth++) {
      if (cursor === taskId) throw badRequest("A task cannot be a subtask of its own subtask");
      if (depth > 20) throw badRequest("Subtasks are nested too deeply");
      const parent: { parentId: string | null } | null = await tx.task.findFirst({
        where: { id: cursor, projectId, deletedAt: null },
        select: { parentId: true },
      });
      if (!parent) throw badRequest("Parent task not found in this project");
      cursor = parent.parentId;
    }
  }
}

export interface CreateArgs {
  workspaceId: string;
  projectId: string;
  actorId: string | null;
  input: Partial<Omit<TaskPatch, "version">> & { title: string };
  depth?: number;
}

export async function createTask(tx: Tx, { workspaceId, projectId, actorId, input, depth = 0 }: CreateArgs) {
  await checkRefs(tx, workspaceId, projectId, input);
  // The row lock taken by this increment serialises numbering per project.
  const project = await tx.project.update({ where: { id: projectId }, data: { taskCounter: { increment: 1 } } });
  const status = input.statusId
    ? await tx.status.findUniqueOrThrow({ where: { id: input.statusId } })
    : await tx.status.findFirstOrThrow({ where: { projectId }, orderBy: { position: "asc" } });
  const last = await tx.task.aggregate({ where: { statusId: status.id }, _max: { position: true } });
  const {
    assigneeIds = [],
    labelIds = [],
    startDate,
    dueDate,
    recurrence,
    fields,
    statusId: _ignored,
    ...rest
  } = input;
  const task = await tx.task.create({
    data: {
      ...rest,
      recurrence: recurrence ?? undefined,
      fields: mergeFields({}, fields ?? {}),
      workspaceId,
      projectId,
      creatorId: actorId,
      number: project.taskCounter,
      statusId: status.id,
      position: (last._max.position ?? 0) + POSITION_GAP,
      startDate: asDate(startDate),
      dueDate: asDate(dueDate),
      sprintAddedAt: input.sprintId ? new Date() : null,
      completedAt: status.category === "DONE" ? new Date() : null,
      startedAt: status.category === "IN_PROGRESS" ? new Date() : null,
      assignees: { create: assigneeIds.map((userId) => ({ userId })) },
      labels: { create: labelIds.map((labelId) => ({ labelId })) },
      followers: {
        create: [...new Set([...assigneeIds, ...(actorId ? [actorId] : [])])].map((userId) => ({ userId })),
      },
    },
  });
  await snapshot(tx, task.id, actorId);
  await activity(tx, {
    workspaceId,
    projectId,
    taskId: task.id,
    actorId,
    verb: "task.created",
    detail: { title: task.title },
  });
  await emit(tx, { workspaceId, projectId, type: "task.created", entityId: task.id, actorId });
  await notify(tx, {
    workspaceId,
    userIds: assigneeIds,
    actorId,
    kind: "assignment",
    title: `You were assigned ${project.key}-${task.number}: ${task.title}`,
    link: taskLink(workspaceId, projectId, task.id),
    dedupeKey: `assign:${task.id}:1`,
  });
  await queueAutomation(tx, workspaceId, task.id, "task.created", 1, depth);
  if (assigneeIds.length) await queueAutomation(tx, workspaceId, task.id, "task.assigned", 1, depth);
  return task.id;
}

const COMPARED = [
  "title",
  "description",
  "statusId",
  "priority",
  "startDate",
  "dueDate",
  "estimateHours",
  "storyPoints",
  "sprintId",
  "milestoneId",
  "parentId",
  "assigneeIds",
  "labelIds",
  "fields",
] as const;

export interface UpdateArgs {
  workspaceId: string;
  taskId: string;
  actorId: string | null;
  patch: TaskPatch;
  depth?: number;
  /** Set by move operations, which position relative to a neighbour. */
  position?: number;
}

/**
 * Optimistic concurrency: the write succeeds only when `patch.version` still matches, otherwise the
 * caller receives the current record and can reconcile. Nothing is ever silently overwritten.
 */
export async function updateTask(tx: Tx, { workspaceId, taskId, actorId, patch, depth = 0, position }: UpdateArgs) {
  const existing = await tx.task.findFirst({
    where: { id: taskId, workspaceId, deletedAt: null },
    include: taskInclude,
  });
  if (!existing) throw notFound("Task");
  const before = toTaskDto(existing);
  const { version, reason, assigneeIds, labelIds, startDate, dueDate, recurrence, fields, ...scalar } = patch;

  const { count } = await tx.task.updateMany({
    where: { id: taskId, workspaceId, version, deletedAt: null },
    data: { version: { increment: 1 } },
  });
  if (!count)
    throw conflict("Someone else changed this task", { current: await readTask(tx, taskId) }, "VERSION_CONFLICT");

  await checkRefs(tx, workspaceId, existing.projectId, patch, taskId);
  const status = patch.statusId ? await tx.status.findUniqueOrThrow({ where: { id: patch.statusId } }) : null;
  const statusChanged = !!status && status.id !== existing.statusId;
  const completed = statusChanged && status.category === "DONE" && before.category !== "DONE";

  const nextStart = startDate === undefined ? before.startDate : startDate;
  const nextDue = dueDate === undefined ? before.dueDate : dueDate;
  if (nextStart && nextDue && nextDue < nextStart) throw badRequest("The due date is before the start date");

  await tx.task.update({
    where: { id: taskId },
    data: {
      ...scalar,
      position,
      fields: fields && mergeFields(before.fields, fields),
      recurrence: recurrence === undefined ? undefined : (recurrence ?? Prisma.DbNull),
      startDate: asDate(startDate),
      dueDate: asDate(dueDate),
      sprintAddedAt:
        patch.sprintId === undefined || patch.sprintId === existing.sprintId
          ? undefined
          : patch.sprintId
            ? new Date()
            : null,
      completedAt: !statusChanged ? undefined : status.category === "DONE" ? new Date() : null,
      startedAt: statusChanged && status.category === "IN_PROGRESS" && !existing.startedAt ? new Date() : undefined,
    },
  });
  if (assigneeIds) {
    await tx.taskAssignee.deleteMany({ where: { taskId } });
    await tx.taskAssignee.createMany({ data: assigneeIds.map((userId) => ({ taskId, userId })), skipDuplicates: true });
    await tx.taskFollower.createMany({ data: assigneeIds.map((userId) => ({ taskId, userId })), skipDuplicates: true });
  }
  if (labelIds) {
    await tx.taskLabel.deleteMany({ where: { taskId } });
    await tx.taskLabel.createMany({ data: labelIds.map((labelId) => ({ taskId, labelId })), skipDuplicates: true });
  }

  const after = await readTask(tx, taskId);
  const changes: Record<string, [unknown, unknown]> = {};
  for (const field of COMPARED) {
    if (JSON.stringify(before[field]) !== JSON.stringify(after[field]))
      changes[field] = field === "description" || field === "fields" ? [null, null] : [before[field], after[field]];
  }
  await emit(tx, { workspaceId, projectId: existing.projectId, type: "task.updated", entityId: taskId, actorId });
  if (!Object.keys(changes).length) return after; // a pure reorder is not history

  await snapshot(tx, taskId, actorId, reason);
  await activity(tx, {
    workspaceId,
    projectId: existing.projectId,
    taskId,
    actorId,
    verb: completed ? "task.completed" : "task.updated",
    detail: { title: after.title, changes: changes as Prisma.InputJsonObject, reason: reason ?? null },
  });

  const link = taskLink(workspaceId, existing.projectId, taskId);
  const newAssignees = after.assigneeIds.filter((id) => !before.assigneeIds.includes(id));
  await notify(tx, {
    workspaceId,
    userIds: newAssignees,
    actorId,
    kind: "assignment",
    title: `You were assigned ${after.key}: ${after.title}`,
    link,
    dedupeKey: `assign:${taskId}:${after.version}`,
  });
  if (newAssignees.length) await queueAutomation(tx, workspaceId, taskId, "task.assigned", after.version, depth);

  if (statusChanged) {
    const followers = await tx.taskFollower.findMany({ where: { taskId } });
    const audience = await projectAudience(workspaceId, existing.projectId);
    await notify(tx, {
      workspaceId,
      userIds: followers.map((f) => f.userId).filter((id) => audience.has(id)),
      actorId,
      kind: "status",
      title: `${after.key} moved to ${status.name}`,
      link,
      dedupeKey: `status:${taskId}:${after.version}`,
    });
    await queueAutomation(tx, workspaceId, taskId, "task.status_changed", after.version, depth);
  }

  if (completed) {
    await queueAutomation(tx, workspaceId, taskId, "task.completed", after.version, depth);
    if (after.parentId) {
      const open = await tx.task.count({
        where: { parentId: after.parentId, deletedAt: null, status: { category: { not: "DONE" } } },
      });
      if (!open)
        await queueAutomation(tx, workspaceId, after.parentId, "task.subtasks_completed", after.version, depth);
    }
    await spawnRecurrence(tx, workspaceId, actorId, after);
  }
  return after;
}

async function spawnRecurrence(tx: Tx, workspaceId: string, actorId: string | null, task: TaskDto) {
  const rule = task.recurrence as { every: number; unit: "day" | "week" | "month" } | null;
  if (!rule) return;
  // Hand the rule to the next occurrence so completing this one again cannot duplicate it.
  await tx.task.update({ where: { id: task.id }, data: { recurrence: Prisma.DbNull } });
  const base = task.dueDate ?? toDay(new Date());
  const audience = await projectAudience(workspaceId, task.projectId);
  await createTask(tx, {
    workspaceId,
    projectId: task.projectId,
    actorId,
    input: {
      title: task.title,
      description: task.description,
      priority: task.priority,
      estimateHours: task.estimateHours,
      storyPoints: task.storyPoints,
      labelIds: task.labelIds,
      fields: task.fields,
      assigneeIds: task.assigneeIds.filter((id) => audience.has(id)),
      startDate: task.startDate ? addInterval(task.startDate, rule.every, rule.unit) : null,
      dueDate: addInterval(base, rule.every, rule.unit),
      recurrence: rule,
    },
  });
}

/** Places a task before `beforeId` (or at the end) of a column. */
export async function moveTask(
  tx: Tx,
  args: {
    workspaceId: string;
    taskId: string;
    actorId: string | null;
    statusId: string;
    beforeId: string | null;
    version: number;
  },
) {
  // One writer per column at a time, so two drags cannot compute the same gap.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${args.statusId}))`;
  const column = async () =>
    tx.task.findMany({
      where: { statusId: args.statusId, deletedAt: null, id: { not: args.taskId } },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      select: { id: true, position: true },
    });
  let siblings = await column();
  const index = args.beforeId ? siblings.findIndex((s) => s.id === args.beforeId) : -1;
  const at = index === -1 ? siblings.length : index;
  const gap = (rows: typeof siblings) => [rows[at - 1]?.position ?? 0, rows[at]?.position] as const;
  let [low, high] = gap(siblings);
  if (high !== undefined && high - low < 0.001) {
    // Gaps exhausted: renumber the column.
    for (const [i, s] of siblings.entries())
      await tx.task.update({ where: { id: s.id }, data: { position: (i + 1) * POSITION_GAP } });
    siblings = await column();
    [low, high] = gap(siblings);
  }
  const position = high === undefined ? low + POSITION_GAP : (low + high) / 2;
  return updateTask(tx, {
    workspaceId: args.workspaceId,
    taskId: args.taskId,
    actorId: args.actorId,
    position,
    patch: { version: args.version, statusId: args.statusId },
  });
}
