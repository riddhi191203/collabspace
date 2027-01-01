import {
  can,
  canProject,
  effectiveProjectRole,
  type ProjectAction,
  type ProjectRole,
  type WorkspaceAction,
  type WorkspaceRole,
} from "@collabspace/shared";
import type { Request, RequestHandler } from "express";
import { db } from "./core";
import { forbidden, notFound } from "./errors";

export interface WorkspaceContext {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
}
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      ws?: WorkspaceContext;
    }
  }
}

export async function membershipOf(userId: string, workspaceId: string): Promise<WorkspaceContext | null> {
  const m = await db.membership.findUnique({ where: { workspaceId_userId: { workspaceId, userId } } });
  return m ? { workspaceId, userId, role: m.role } : null;
}

/** Every `/w/:workspaceId` route passes through here; non-members cannot tell the workspace exists. */
export const workspaceScope: RequestHandler = async (req, _res, next) => {
  const ctx = await membershipOf(req.auth!.userId, String(req.params.workspaceId));
  if (!ctx) throw notFound("Workspace");
  if (!["GET", "HEAD"].includes(req.method) && !req.path.startsWith("/settings")) {
    const ws = await db.workspace.findUniqueOrThrow({ where: { id: ctx.workspaceId }, select: { archivedAt: true } });
    if (ws.archivedAt) throw forbidden("This workspace is archived and read-only");
  }
  req.ws = ctx;
  next();
};

export function authorize(req: Request, action: WorkspaceAction): WorkspaceContext {
  if (!can(req.ws!.role, action)) throw forbidden();
  return req.ws!;
}

/** Projects the caller may see, with their effective role in each. */
export async function accessibleProjects(ctx: WorkspaceContext): Promise<Map<string, ProjectRole>> {
  const rows = await db.project.findMany({
    where: { workspaceId: ctx.workspaceId },
    select: { id: true, isPrivate: true, members: { where: { userId: ctx.userId }, select: { role: true } } },
  });
  const out = new Map<string, ProjectRole>();
  for (const p of rows) {
    const role = effectiveProjectRole({
      workspaceRole: ctx.role,
      isPrivate: p.isPrivate,
      membershipRole: p.members[0]?.role ?? null,
    });
    if (role) out.set(p.id, role);
  }
  return out;
}

export async function projectAccess(ctx: WorkspaceContext, projectId: string, action: ProjectAction) {
  const project = await db.project.findFirst({
    where: { id: projectId, workspaceId: ctx.workspaceId },
    include: { members: { where: { userId: ctx.userId } } },
  });
  if (!project) throw notFound("Project");
  const role = effectiveProjectRole({
    workspaceRole: ctx.role,
    isPrivate: project.isPrivate,
    membershipRole: project.members[0]?.role ?? null,
  });
  if (!role) throw notFound("Project");
  if (!canProject(role, action)) throw forbidden();
  if (project.archivedAt && action !== "project:view" && action !== "project:update" && action !== "project:delete")
    throw forbidden("This project is archived");
  return { project, role };
}

export async function taskAccess(
  ctx: WorkspaceContext,
  taskId: string,
  action: ProjectAction,
  { deleted = false } = {},
) {
  const task = await db.task.findFirst({
    where: { id: taskId, workspaceId: ctx.workspaceId, deletedAt: deleted ? { not: null } : null },
  });
  if (!task) throw notFound("Task");
  await projectAccess(ctx, task.projectId, action);
  return task;
}

/** Ids of users who can currently see a project: the only valid assignees, mentions and recipients. */
export async function projectAudience(workspaceId: string, projectId: string): Promise<Set<string>> {
  const [project, members] = await Promise.all([
    db.project.findFirstOrThrow({ where: { id: projectId, workspaceId }, include: { members: true } }),
    db.membership.findMany({ where: { workspaceId } }),
  ]);
  const explicit = new Map(project.members.map((m) => [m.userId, m.role]));
  return new Set(
    members
      .filter((m) =>
        effectiveProjectRole({
          workspaceRole: m.role,
          isPrivate: project.isPrivate,
          membershipRole: explicit.get(m.userId) ?? null,
        }),
      )
      .map((m) => m.userId),
  );
}

export async function audit(
  req: Request,
  action: string,
  target = "",
  workspaceId: string | null = req.ws?.workspaceId ?? null,
) {
  await db.auditLog.create({
    data: { workspaceId, actorId: req.auth?.userId ?? null, action, target, ip: req.ip ?? "" },
  });
}
