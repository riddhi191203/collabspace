/** Central authorization policy. Controllers never compare roles; they ask `can()`. */
export const WORKSPACE_ROLES = ["OWNER", "ADMIN", "MEMBER", "GUEST"] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];
export const PROJECT_ROLES = ["LEAD", "EDITOR", "COMMENTER", "VIEWER"] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

const STAFF: readonly WorkspaceRole[] = ["OWNER", "ADMIN"];
const FULL: readonly WorkspaceRole[] = ["OWNER", "ADMIN", "MEMBER"];

export const WORKSPACE_POLICY = {
  "workspace:view": WORKSPACE_ROLES,
  "workspace:update": STAFF,
  "workspace:archive": ["OWNER"],
  "workspace:delete": ["OWNER"],
  "workspace:transfer": ["OWNER"],
  "members:view": FULL,
  "members:invite": STAFF,
  "members:manage": STAFF,
  "project:create": FULL,
  "document:create": FULL,
  "channel:create": FULL,
  "analytics:view": STAFF,
  "activity:view": FULL,
  "automation:manage": STAFF,
  "integration:manage": STAFF,
  "audit:view": STAFF,
} as const satisfies Record<string, readonly WorkspaceRole[]>;
export type WorkspaceAction = keyof typeof WORKSPACE_POLICY;

export function can(role: WorkspaceRole, action: WorkspaceAction): boolean {
  return (WORKSPACE_POLICY[action] as readonly WorkspaceRole[]).includes(role);
}

export const PROJECT_POLICY = {
  "project:view": ["LEAD", "EDITOR", "COMMENTER", "VIEWER"],
  "comment:create": ["LEAD", "EDITOR", "COMMENTER"],
  "task:create": ["LEAD", "EDITOR"],
  "task:update": ["LEAD", "EDITOR"],
  "task:delete": ["LEAD", "EDITOR"],
  "file:upload": ["LEAD", "EDITOR"],
  "project:update": ["LEAD"],
  "project:members": ["LEAD"],
  "project:delete": ["LEAD"],
  "share:manage": ["LEAD"],
} as const satisfies Record<string, readonly ProjectRole[]>;
export type ProjectAction = keyof typeof PROJECT_POLICY;

export interface ProjectAccessInput {
  workspaceRole: WorkspaceRole;
  isPrivate: boolean;
  membershipRole: ProjectRole | null;
}

/** Effective project role, or null when the user must not learn the project exists. */
export function effectiveProjectRole({
  workspaceRole,
  isPrivate,
  membershipRole,
}: ProjectAccessInput): ProjectRole | null {
  if (STAFF.includes(workspaceRole)) return "LEAD";
  if (workspaceRole === "GUEST") {
    if (!membershipRole) return null;
    return membershipRole === "LEAD" ? "EDITOR" : membershipRole; // guests never administer
  }
  if (membershipRole === "LEAD") return "LEAD";
  if (isPrivate) return membershipRole;
  return "EDITOR"; // workspace-visible projects are editable by every member
}

export function canProject(role: ProjectRole | null, action: ProjectAction): boolean {
  return role !== null && (PROJECT_POLICY[action] as readonly ProjectRole[]).includes(role);
}

/** Whether `actor` may change or remove a member currently holding `target`, optionally giving them `next`. */
export function canManageMember(actor: WorkspaceRole, target: WorkspaceRole, next?: WorkspaceRole): boolean {
  if (target === "OWNER" || next === "OWNER") return false; // ownership only moves through transfer
  if (actor === "OWNER") return true;
  if (actor !== "ADMIN") return false;
  return target !== "ADMIN" && next !== "ADMIN";
}
