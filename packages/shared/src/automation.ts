import { z } from "zod";
import { PRIORITIES } from "./schemas";

export const TRIGGERS = [
  "task.created",
  "task.status_changed",
  "task.assigned",
  "task.completed",
  "task.due_soon",
  "task.overdue",
  "task.subtasks_completed",
] as const;
export type Trigger = (typeof TRIGGERS)[number];

const id = z.string().min(10).max(40);

export const conditionSchema = z.discriminatedUnion("field", [
  z.strictObject({ field: z.literal("priority"), op: z.enum(["is", "is_not"]), value: z.enum(PRIORITIES) }),
  z.strictObject({ field: z.literal("project"), op: z.enum(["is", "is_not"]), value: id }),
  z.strictObject({ field: z.literal("label"), op: z.enum(["is", "is_not"]), value: id }),
  z.strictObject({ field: z.literal("assignee"), op: z.enum(["is", "is_not"]), value: id }),
  z.strictObject({ field: z.literal("status"), op: z.enum(["is", "is_not"]), value: id }),
]);
export type Condition = z.infer<typeof conditionSchema>;

export const actionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("assign"), userId: id }),
  z.strictObject({ type: z.literal("set_status"), statusId: id }),
  z.strictObject({ type: z.literal("add_label"), labelId: id }),
  z.strictObject({ type: z.literal("set_priority"), priority: z.enum(PRIORITIES) }),
  z.strictObject({ type: z.literal("create_subtask"), title: z.string().trim().min(1).max(200) }),
  z.strictObject({ type: z.literal("notify"), userId: id, message: z.string().trim().min(1).max(200) }),
  z.strictObject({ type: z.literal("comment"), body: z.string().trim().min(1).max(1000) }),
  z.strictObject({ type: z.literal("create_followup"), title: z.string().trim().min(1).max(200) }),
]);
export type Action = z.infer<typeof actionSchema>;

export const automationSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  projectId: id.nullable().default(null),
  trigger: z.enum(TRIGGERS),
  conditions: z.array(conditionSchema).max(8).default([]),
  actions: z.array(actionSchema).min(1, "Add at least one action").max(8),
  enabled: z.boolean().default(true),
});
export type AutomationInput = z.infer<typeof automationSchema>;

export interface AutomationTaskFacts {
  priority: string;
  projectId: string;
  statusId: string;
  labelIds: string[];
  assigneeIds: string[];
}

export function evaluateCondition(c: Condition, t: AutomationTaskFacts): boolean {
  const matches =
    c.field === "priority"
      ? t.priority === c.value
      : c.field === "project"
        ? t.projectId === c.value
        : c.field === "status"
          ? t.statusId === c.value
          : c.field === "label"
            ? t.labelIds.includes(c.value)
            : t.assigneeIds.includes(c.value);
  return c.op === "is" ? matches : !matches;
}

/** All conditions must hold. */
export const evaluateConditions = (conditions: Condition[], task: AutomationTaskFacts): boolean =>
  conditions.every((c) => evaluateCondition(c, task));

/** An automation-caused event may trigger further rules only this deep. */
export const MAX_AUTOMATION_DEPTH = 3;
