import { z } from "zod";
import { PROJECT_ROLES, WORKSPACE_ROLES } from "./permissions";

export const PRIORITIES = ["NONE", "LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const STATUS_CATEGORIES = ["BACKLOG", "TODO", "IN_PROGRESS", "DONE", "CANCELLED"] as const;
export type StatusCategory = (typeof STATUS_CATEGORIES)[number];
export const PROJECT_STATES = ["PLANNED", "ACTIVE", "PAUSED", "COMPLETED"] as const;

const id = z.string().min(10).max(40);
const name = z.string().trim().min(1, "Required").max(120);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour");
const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email").max(254));
const isoDate = z.iso.date();
const version = z.number().int().positive();

export const passwordSchema = z
  .string()
  .min(10, "At least 10 characters")
  .max(200)
  .regex(/[a-z]/, "Add a lowercase letter")
  .regex(/[A-Z]/, "Add an uppercase letter")
  .regex(/[0-9]/, "Add a number");

export const registerSchema = z.strictObject({ name, email, password: passwordSchema });
export const loginSchema = z.strictObject({ email, password: z.string().min(1).max(200) });
export const emailOnlySchema = z.strictObject({ email });
export const tokenSchema = z.strictObject({ token: z.string().min(20).max(200) });
export const resetPasswordSchema = z.strictObject({ token: z.string().min(20).max(200), password: passwordSchema });
export const changePasswordSchema = z.strictObject({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
});
export const updateProfileSchema = z.strictObject({
  name: name.optional(),
  theme: z.enum(["light", "dark", "system"]).optional(),
});
export const deleteAccountSchema = z.strictObject({ password: z.string().min(1).max(200) });

export const pushEndpointSchema = z.strictObject({ endpoint: z.url().max(1000) });
export const pushSubscriptionSchema = pushEndpointSchema.extend({
  keys: z.strictObject({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
});

export const createWorkspaceSchema = z.strictObject({ name, accent: color.optional() });
export const updateWorkspaceSchema = z.strictObject({
  name: name.optional(),
  accent: color.optional(),
  weeklyCapacityHours: z.number().int().min(1).max(168).optional(),
});
export const inviteSchema = z.strictObject({
  email,
  role: z.enum(WORKSPACE_ROLES).exclude(["OWNER"]),
  projectIds: z.array(id).max(20).default([]),
});
export const memberRoleSchema = z.strictObject({ role: z.enum(WORKSPACE_ROLES).exclude(["OWNER"]) });
export const transferSchema = z.strictObject({ userId: id, password: z.string().min(1).max(200) });
export const confirmNameSchema = z.strictObject({ confirm: z.string().max(120) });

export const createProjectSchema = z.strictObject({
  name,
  key: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9]{1,5}$/, "2-6 letters or digits"),
  description: z.string().max(4000).default(""),
  color: color.default("#3b5bdb"),
  icon: z.string().max(40).default("folder"),
  isPrivate: z.boolean().default(false),
  template: z.enum(["kanban", "software", "marketing"]).default("kanban"),
  /** A saved workspace template; takes the place of `template`. */
  templateId: id.optional(),
});
export const updateProjectSchema = z.strictObject({
  version,
  name: name.optional(),
  description: z.string().max(4000).optional(),
  color: color.optional(),
  icon: z.string().max(40).optional(),
  isPrivate: z.boolean().optional(),
  state: z.enum(PROJECT_STATES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  ownerId: id.nullable().optional(),
  startDate: isoDate.nullable().optional(),
  targetDate: isoDate.nullable().optional(),
});
export const projectMemberSchema = z.strictObject({ userId: id, role: z.enum(PROJECT_ROLES) });
export const statusSchema = z.strictObject({
  name,
  category: z.enum(STATUS_CATEGORIES),
  color: color.default("#8b8f98"),
});
export const updateStatusSchema = z.strictObject({
  name: name.optional(),
  color: color.optional(),
  category: z.enum(STATUS_CATEGORIES).optional(),
  position: z.number().int().min(0).max(50).optional(),
});
export const milestoneSchema = z.strictObject({ name, dueDate: isoDate, done: z.boolean().default(false) });
export const labelSchema = z.strictObject({ name: z.string().trim().min(1).max(40), color });

export const recurrenceSchema = z.strictObject({
  every: z.number().int().min(1).max(52),
  unit: z.enum(["day", "week", "month"]),
});

export const FIELD_TYPES = ["TEXT", "NUMBER", "DATE", "SELECT", "CHECKBOX"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export const customFieldSchema = z
  .strictObject({
    name: z.string().trim().min(1, "Name the field").max(40),
    type: z.enum(FIELD_TYPES),
    options: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  })
  .refine((f) => f.type !== "SELECT" || f.options.length > 0, {
    message: "Add at least one option",
    path: ["options"],
  });
export type FieldValue = string | number | boolean;
/** Keyed by field id; null clears a value. */
const fieldValues = z.record(id, z.union([z.string().max(500), z.number(), z.boolean(), z.null()]));

export const saveTemplateSchema = z.strictObject({ name, includeTasks: z.boolean().default(false) });

const taskFields = {
  title: z.string().trim().min(1, "Give the task a title").max(300),
  description: z.string().max(20000),
  statusId: id,
  priority: z.enum(PRIORITIES),
  assigneeIds: z.array(id).max(10),
  labelIds: z.array(id).max(20),
  startDate: isoDate.nullable(),
  dueDate: isoDate.nullable(),
  estimateHours: z.number().min(0).max(1000).nullable(),
  storyPoints: z.number().int().min(0).max(100).nullable(),
  sprintId: id.nullable(),
  milestoneId: id.nullable(),
  parentId: id.nullable(),
  recurrence: recurrenceSchema.nullable(),
  fields: fieldValues,
};

export const createTaskSchema = z.strictObject({
  title: taskFields.title,
  description: taskFields.description.optional(),
  statusId: id.optional(),
  priority: taskFields.priority.optional(),
  assigneeIds: taskFields.assigneeIds.optional(),
  labelIds: taskFields.labelIds.optional(),
  startDate: taskFields.startDate.optional(),
  dueDate: taskFields.dueDate.optional(),
  estimateHours: taskFields.estimateHours.optional(),
  storyPoints: taskFields.storyPoints.optional(),
  sprintId: taskFields.sprintId.optional(),
  milestoneId: taskFields.milestoneId.optional(),
  parentId: taskFields.parentId.optional(),
  fields: fieldValues.optional(),
});

export const taskPatchSchema = z
  .strictObject(taskFields)
  .partial()
  .extend({ version, reason: z.string().max(200).optional() });
export type TaskPatch = z.infer<typeof taskPatchSchema>;

/** Move is expressed relative to a neighbour so concurrent reorders stay correct. */
export const moveTaskSchema = z.strictObject({ statusId: id, beforeId: id.nullable(), version });
export const bulkTaskSchema = z.strictObject({
  ids: z.array(id).min(1).max(100),
  statusId: id.optional(),
  priority: z.enum(PRIORITIES).optional(),
  assigneeIds: z.array(id).max(10).optional(),
  delete: z.boolean().optional(),
});
export const dependencySchema = z.strictObject({ targetId: id, type: z.enum(["BLOCKS", "BLOCKED_BY", "RELATES"]) });
export const checklistSchema = z.strictObject({ text: z.string().trim().min(1).max(300) });
export const checklistPatchSchema = z.strictObject({
  text: z.string().trim().min(1).max(300).optional(),
  done: z.boolean().optional(),
});
export const commentSchema = z.strictObject({
  body: z.string().trim().min(1, "Write something first").max(10000),
  mentionIds: z.array(id).max(20).default([]),
});
export const reactionSchema = z.strictObject({ emoji: z.string().min(1).max(8) });

export const sprintSchema = z
  .strictObject({
    name,
    goal: z.string().max(500).default(""),
    startDate: isoDate,
    endDate: isoDate,
    capacityPoints: z.number().int().min(0).max(1000).nullable().default(null),
  })
  .refine((s) => s.endDate >= s.startDate, { message: "End date is before start date", path: ["endDate"] });
export const completeSprintSchema = z.strictObject({ carryOverTo: id.nullable() });
export const timeEntrySchema = z.strictObject({
  minutes: z.number().int().min(1).max(1440),
  date: isoDate,
  note: z.string().max(300).default(""),
});
export const capacitySchema = z.strictObject({ weeklyCapacityHours: z.number().int().min(0).max(168) });

export const createDocumentSchema = z.strictObject({
  title: z.string().trim().max(200).default("Untitled"),
  projectId: id.nullable().default(null),
  parentId: id.nullable().default(null),
  template: z.enum(["blank", "meeting", "spec"]).default("blank"),
});
export const updateDocumentSchema = z.strictObject({
  title: z.string().trim().min(1).max(200).optional(),
  parentId: id.nullable().optional(),
});

export const channelSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "Lowercase letters, digits and dashes"),
  projectId: id.nullable().default(null),
  isPrivate: z.boolean().default(false),
  memberIds: z.array(id).max(50).default([]),
});
export const dmSchema = z.strictObject({ userId: id });
export const messageSchema = z.strictObject({
  body: z.string().trim().min(1).max(4000),
  clientId: z.string().min(8).max(64),
  parentId: id.nullable().default(null),
  mentionIds: z.array(id).max(20).default([]),
});
export const editMessageSchema = z.strictObject({ body: z.string().trim().min(1).max(4000) });

export const notificationPrefsSchema = z.strictObject({
  assignment: z.boolean(),
  mention: z.boolean(),
  comment: z.boolean(),
  status: z.boolean(),
  deadline: z.boolean(),
  email: z.boolean(),
});
export type NotificationPrefs = z.infer<typeof notificationPrefsSchema>;

export const shareLinkSchema = z.strictObject({
  fields: z.array(z.enum(["status", "priority", "dueDate", "milestones", "description"])).max(5),
  expiresInDays: z.number().int().min(1).max(365).nullable().default(30),
});
export const githubLinkSchema = z.strictObject({
  repo: z
    .string()
    .trim()
    .regex(/^[\w.-]+\/[\w.-]+$/, "Use owner/repository"),
  projectId: id,
  closeOnMerge: z.boolean().default(false),
});
