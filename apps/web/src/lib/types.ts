import type { Priority, ProjectRole, StatusCategory, WorkspaceRole, FieldType, FieldValue } from "@collabspace/shared";

export interface Me {
  user: { id: string; name: string; email: string; theme: string; isDemo: boolean; hasAvatar: boolean };
  csrfToken: string;
  workspaces: { id: string; name: string; accent: string; role: WorkspaceRole; archived: boolean }[];
}
export interface Workspace {
  id: string;
  name: string;
  accent: string;
  role: WorkspaceRole;
  archived: boolean;
  weeklyCapacityHours: number;
  storage: { used: number; quota: number };
}
export interface Member {
  userId: string;
  name: string;
  email: string | null;
  hasAvatar: boolean;
  role: WorkspaceRole;
  weeklyCapacityHours: number | null;
}
export interface Project {
  id: string;
  key: string;
  name: string;
  description: string;
  color: string;
  isPrivate: boolean;
  state: string;
  priority: Priority;
  ownerId: string | null;
  version: number;
  archived: boolean;
  startDate: string | null;
  targetDate: string | null;
  favorite: boolean;
  role: ProjectRole;
  taskCount: number;
  doneCount: number;
}
export interface Status {
  id: string;
  name: string;
  color: string;
  category: StatusCategory;
  position: number;
}
export interface Milestone {
  id: string;
  name: string;
  dueDate: string;
  done: boolean;
}
export interface Sprint {
  id: string;
  name: string;
  goal: string;
  startDate: string;
  endDate: string;
  capacityPoints: number | null;
  startedAt: string | null;
  completedAt: string | null;
  completedPoints: number | null;
}
export interface ProjectDetail extends Omit<Project, "favorite" | "taskCount" | "doneCount" | "archived"> {
  archivedAt: string | null;
  statuses: Status[];
  milestones: Milestone[];
  fields: CustomField[];
  sprints: Sprint[];
  members: { userId: string; role: ProjectRole }[];
}
export interface CustomField {
  id: string;
  name: string;
  type: FieldType;
  options: string[];
}
export interface Task {
  fields: Record<string, FieldValue>;
  id: string;
  projectId: string;
  key: string;
  title: string;
  description: string;
  statusId: string;
  category: StatusCategory;
  priority: Priority;
  position: number;
  assigneeIds: string[];
  labelIds: string[];
  startDate: string | null;
  dueDate: string | null;
  estimateHours: number | null;
  storyPoints: number | null;
  sprintId: string | null;
  milestoneId: string | null;
  parentId: string | null;
  recurrence: { every: number; unit: "day" | "week" | "month" } | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  subtaskCount: number;
  subtaskDone: number;
  checklistCount: number;
  checklistDone: number;
  commentCount: number;
  blocked: boolean;
  /** Set on tasks that exist only in the offline queue. */
  pending?: boolean;
}
export interface Comment {
  id: string;
  authorId: string | null;
  body: string;
  system: boolean;
  createdAt: string;
}
export interface Activity {
  id: string;
  actorId: string | null;
  verb: string;
  detail: { title?: string; name?: string; changes?: Record<string, [unknown, unknown]>; reason?: string | null };
  projectId: string | null;
  taskId: string | null;
  createdAt: string;
}
export interface FileMeta {
  id: string;
  name: string;
  size: number;
  mime: string;
}
export interface TaskDetail extends Task {
  checklist: { id: string; text: string; done: boolean }[];
  comments: Comment[];
  versions: {
    version: number;
    authorId: string | null;
    reason: string | null;
    createdAt: string;
    snapshot: Record<string, unknown>;
  }[];
  history: Activity[];
  dependencies: {
    relation: "BLOCKS" | "BLOCKED_BY" | "RELATES";
    task: { id: string; key: string; title: string; category: string; projectId: string };
  }[];
  subtasks: Task[];
  timeEntries: { id: string; userId: string; minutes: number; date: string; note: string; startedAt: string | null }[];
  attachments: FileMeta[];
  links: { id: string; kind: string; ref: string; title: string; url: string; state: string }[];
  following: boolean;
}
export interface Label {
  id: string;
  name: string;
  color: string;
}
export interface Channel {
  id: string;
  name: string;
  kind: "PUBLIC" | "PRIVATE" | "DIRECT";
  projectId: string | null;
  muted: boolean;
  unread: number;
}
export interface Message {
  id: string;
  authorId: string | null;
  parentId: string | null;
  body: string;
  clientId: string;
  pinned: boolean;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  replyCount: number;
  reactions: { userId: string; emoji: string }[];
  attachments: FileMeta[];
  pending?: boolean;
  failed?: boolean;
}
export interface DocSummary {
  id: string;
  title: string;
  projectId: string | null;
  parentId: string | null;
  updatedAt: string;
  favorite: boolean;
}
export interface Notice {
  id: string;
  kind: string;
  title: string;
  link: string;
  readAt: string | null;
  createdAt: string;
}
