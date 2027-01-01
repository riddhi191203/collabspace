import {
  addDays,
  capacitySchema,
  completeSprintSchema,
  criticalPath,
  dayRange,
  daysBetween,
  median,
  sprintSchema,
  sprintSeries,
  toDay,
} from "@collabspace/shared";
import { Router } from "express";
import { accessibleProjects, authorize, projectAccess } from "../lib/access";
import { db } from "../lib/core";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { emit } from "../lib/events";
import { asDate, body, ok, param, query } from "../lib/http";

export const planningRouter = Router({ mergeParams: true });

// ---- schedule & dependency graph ----

planningRouter.get("/projects/:projectId/schedule", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:view");
  const tasks = await db.task.findMany({
    where: { projectId: project.id, deletedAt: null, status: { category: { not: "CANCELLED" } } },
    select: { id: true, startDate: true, dueDate: true, estimateHours: true },
    take: 1000,
  });
  const ids = tasks.map((t) => t.id);
  const edges = (
    await db.taskDependency.findMany({ where: { type: "BLOCKS", fromId: { in: ids }, toId: { in: ids } } })
  ).map((e) => ({
    from: e.fromId,
    to: e.toId,
  }));
  // Duration: the dated span if both ends are set, else the estimate at 8h/day, else one day.
  const duration = (t: (typeof tasks)[number]) =>
    t.startDate && t.dueDate
      ? daysBetween(toDay(t.startDate), toDay(t.dueDate)) + 1
      : t.estimateHours
        ? Math.ceil(t.estimateHours / 8)
        : 1;
  const path = criticalPath(
    tasks.map((t) => ({ id: t.id, duration: duration(t) })),
    edges,
  );
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const conflicts = edges.filter(({ from, to }) => {
    const a = byId.get(from)?.dueDate;
    const b = byId.get(to)?.startDate;
    return a && b && b <= a;
  });
  ok(res, {
    edges,
    conflicts,
    length: path?.length ?? 0,
    critical: path ? [...path.tasks.values()].filter((t) => t.critical).map((t) => t.id) : [],
  });
});

// ---- sprints ----

const sprintOf = async (projectId: string, sprintId: string) => {
  const sprint = await db.sprint.findFirst({ where: { id: sprintId, projectId } });
  if (!sprint) throw notFound("Sprint");
  return sprint;
};

planningRouter.post("/projects/:projectId/sprints", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:update");
  const { startDate, endDate, ...input } = body(req, sprintSchema);
  const sprint = await db.sprint.create({
    data: { ...input, projectId: project.id, startDate: asDate(startDate)!, endDate: asDate(endDate)! },
  });
  await db.$transaction((tx) =>
    emit(tx, {
      workspaceId: req.ws!.workspaceId,
      projectId: project.id,
      type: "project.updated",
      entityId: project.id,
    }),
  );
  ok(res, { id: sprint.id }, 201);
});

planningRouter.post("/projects/:projectId/sprints/:sprintId/start", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:update");
  const sprint = await sprintOf(project.id, param(req, "sprintId"));
  if (sprint.startedAt || sprint.completedAt) throw conflict("This sprint has already started");
  if (await db.sprint.findFirst({ where: { projectId: project.id, startedAt: { not: null }, completedAt: null } }))
    throw conflict("Complete the active sprint first");
  await db.$transaction(async (tx) => {
    await tx.sprint.update({ where: { id: sprint.id }, data: { startedAt: new Date() } });
    await emit(tx, {
      workspaceId: req.ws!.workspaceId,
      projectId: project.id,
      type: "project.updated",
      entityId: project.id,
    });
  });
  ok(res, { started: true });
});

const historyOf = (
  tasks: { storyPoints: number | null; sprintAddedAt: Date | null; completedAt: Date | null; createdAt: Date }[],
) =>
  tasks.map((t) => ({
    points: t.storyPoints ?? 0,
    addedOn: toDay(t.sprintAddedAt ?? t.createdAt),
    completedOn: t.completedAt ? toDay(t.completedAt) : null,
  }));

planningRouter.post("/projects/:projectId/sprints/:sprintId/complete", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:update");
  const sprint = await sprintOf(project.id, param(req, "sprintId"));
  const { carryOverTo } = body(req, completeSprintSchema);
  if (!sprint.startedAt || sprint.completedAt) throw conflict("Only the active sprint can be completed");
  if (carryOverTo) {
    const next = await sprintOf(project.id, carryOverTo);
    if (next.completedAt || next.id === sprint.id) throw badRequest("Choose an open sprint to carry work into");
  }
  await db.$transaction(async (tx) => {
    const tasks = await tx.task.findMany({
      where: { sprintId: sprint.id, deletedAt: null },
      include: { status: true },
    });
    const finished = tasks.filter((t) => t.status.category === "DONE");
    const open = tasks.filter((t) => t.status.category !== "DONE");
    await tx.sprint.update({
      where: { id: sprint.id },
      data: {
        completedAt: new Date(),
        completedPoints: finished.reduce((s, t) => s + (t.storyPoints ?? 0), 0),
        // Frozen so that moving unfinished work does not rewrite this sprint's history.
        snapshot: { tasks: historyOf(tasks), total: tasks.length, done: finished.length },
      },
    });
    await tx.task.updateMany({
      where: { id: { in: open.map((t) => t.id) } },
      data: { sprintId: carryOverTo, sprintAddedAt: carryOverTo ? new Date() : null, version: { increment: 1 } },
    });
    await emit(tx, {
      workspaceId: req.ws!.workspaceId,
      projectId: project.id,
      type: "project.updated",
      entityId: project.id,
    });
  });
  ok(res, { completed: true });
});

planningRouter.get("/projects/:projectId/sprints/:sprintId/report", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "project:view");
  const sprint = await sprintOf(project.id, param(req, "sprintId"));
  const frozen = sprint.snapshot as { tasks: ReturnType<typeof historyOf> } | null;
  const tasks = frozen?.tasks ?? historyOf(await db.task.findMany({ where: { sprintId: sprint.id, deletedAt: null } }));
  const today = toDay(sprint.completedAt ?? new Date());
  const past = await db.sprint.findMany({
    where: { projectId: project.id, completedAt: { not: null } },
    orderBy: { completedAt: "desc" },
    take: 8,
  });
  ok(res, {
    series: sprintSeries(tasks, toDay(sprint.startDate), toDay(sprint.endDate), today),
    velocity: past.reverse().map((s) => ({ name: s.name, points: s.completedPoints ?? 0 })),
  });
});

// ---- workload & time ----

planningRouter.get("/workload", async (req, res) => {
  const ctx = authorize(req, "members:view");
  const projects = [...(await accessibleProjects(ctx)).keys()];
  const ws = await db.workspace.findUniqueOrThrow({ where: { id: ctx.workspaceId } });
  const now = new Date();
  const monday = addDays(toDay(now), -((now.getUTCDay() + 6) % 7));
  const weekStart = query(req, "week") ?? monday;
  const weeks = Array.from({ length: 4 }, (_, i) => addDays(weekStart, i * 7));
  const [members, tasks] = await Promise.all([
    db.membership.findMany({
      where: { workspaceId: ctx.workspaceId, role: { not: "GUEST" } },
      include: { user: true },
    }),
    db.task.findMany({
      where: {
        workspaceId: ctx.workspaceId,
        projectId: { in: projects },
        deletedAt: null,
        status: { category: { notIn: ["DONE", "CANCELLED"] } },
      },
      include: { assignees: true },
      take: 2000,
    }),
  ]);
  ok(res, {
    weeks,
    members: members.map((m) => {
      const mine = tasks.filter((t) => t.assignees.some((a) => a.userId === m.userId));
      const hours = weeks.map(() => 0);
      let unscheduled = 0;
      for (const t of mine) {
        const share = (t.estimateHours ?? 0) / t.assignees.length;
        if (!t.dueDate && !t.startDate) {
          unscheduled += share;
          continue;
        }
        // Spread the effort evenly over the weekdays between start and due.
        const from = toDay(t.startDate ?? t.dueDate!);
        const to = toDay(t.dueDate ?? t.startDate!);
        const days = dayRange(from, to).filter((d) => ![0, 6].includes(new Date(d).getUTCDay()));
        const spread = days.length ? days : [to];
        for (const d of spread) {
          const index = Math.floor(daysBetween(weekStart, d) / 7);
          if (index >= 0 && index < weeks.length) hours[index]! += share / spread.length;
        }
      }
      return {
        userId: m.userId,
        name: m.user.name,
        capacity: m.weeklyCapacityHours ?? ws.weeklyCapacityHours,
        taskCount: mine.length,
        unestimated: mine.filter((t) => t.estimateHours === null).length,
        unscheduledHours: Math.round(unscheduled * 10) / 10,
        hours: hours.map((h) => Math.round(h * 10) / 10),
      };
    }),
  });
});

planningRouter.put("/workload/:userId/capacity", async (req, res) => {
  const userId = param(req, "userId");
  const ctx = req.ws!;
  if (userId !== ctx.userId) authorize(req, "members:manage");
  else if (ctx.role === "GUEST") throw forbidden();
  const { weeklyCapacityHours } = body(req, capacitySchema);
  const { count } = await db.membership.updateMany({
    where: { workspaceId: ctx.workspaceId, userId },
    data: { weeklyCapacityHours },
  });
  if (!count) throw notFound("Member");
  ok(res, { saved: true });
});

// ---- analytics ----

planningRouter.get("/analytics", async (req, res) => {
  const ctx = authorize(req, "activity:view");
  const access = await accessibleProjects(ctx);
  const projectId = query(req, "projectId");
  if (projectId && !access.has(projectId)) throw notFound("Project");
  const today = toDay(new Date());
  const to = query(req, "to") ?? today;
  const from = query(req, "from") ?? addDays(to, -29);
  if (Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to)) || from > to || daysBetween(from, to) > 180)
    throw badRequest("Choose a date range of up to 180 days");
  const member = query(req, "userId");
  const tasks = await db.task.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      projectId: projectId ?? { in: [...access.keys()] },
      deletedAt: null,
      assignees: member ? { some: { userId: member } } : undefined,
    },
    include: {
      status: true,
      assignees: true,
      timeEntries: { select: { minutes: true } },
      project: { select: { key: true } },
    },
    take: 5000,
  });
  const live = tasks.filter((t) => t.status.category !== "CANCELLED");
  const inRange = (d: Date | null) => !!d && toDay(d) >= from && toDay(d) <= to;
  const completed = live.filter((t) => inRange(t.completedAt));
  const count = <K extends string>(key: (t: (typeof live)[number]) => K) =>
    live.reduce<Partial<Record<K, number>>>((acc, t) => ({ ...acc, [key(t)]: (acc[key(t)] ?? 0) + 1 }), {});
  const days = (a: Date, b: Date) => Math.max(0, (b.getTime() - a.getTime()) / 86_400_000);

  ok(res, {
    from,
    to,
    totals: {
      open: live.filter((t) => t.status.category !== "DONE").length,
      completed: live.filter((t) => t.status.category === "DONE").length,
      completedInRange: completed.length,
      overdue: live.filter((t) => t.status.category !== "DONE" && t.dueDate && toDay(t.dueDate) < today).length,
      inProgress: live.filter((t) => t.status.category === "IN_PROGRESS").length,
      estimatedHours: live.reduce((s, t) => s + (t.estimateHours ?? 0), 0),
      loggedHours: Math.round(live.reduce((s, t) => s + t.timeEntries.reduce((m, e) => m + e.minutes, 0), 0) / 6) / 10,
      // Cycle: started → completed. Lead: created → completed. Medians, over tasks finished in range.
      cycleDays: median(completed.filter((t) => t.startedAt).map((t) => days(t.startedAt!, t.completedAt!))),
      leadDays: median(completed.map((t) => days(t.createdAt, t.completedAt!))),
    },
    byStatus: count((t) => t.status.category),
    byPriority: count((t) => t.priority),
    trend: dayRange(from, to).map((day) => {
      const created = live.filter((t) => toDay(t.createdAt) <= day);
      const finished = created.filter((t) => t.completedAt && toDay(t.completedAt) <= day);
      const started = created.filter(
        (t) => t.startedAt && toDay(t.startedAt) <= day && !(t.completedAt && toDay(t.completedAt) <= day),
      );
      return {
        day,
        created: live.filter((t) => toDay(t.createdAt) === day).length,
        completed: live.filter((t) => t.completedAt && toDay(t.completedAt) === day).length,
        // Cumulative flow, derived from each task's timestamps.
        done: finished.length,
        active: started.length,
        waiting: created.length - finished.length - started.length,
      };
    }),
    rows: completed.slice(0, 1000).map((t) => ({
      key: `${t.project.key}-${t.number}`,
      title: t.title,
      priority: t.priority,
      completed: toDay(t.completedAt!),
      estimateHours: t.estimateHours,
      loggedHours: Math.round(t.timeEntries.reduce((m, e) => m + e.minutes, 0) / 6) / 10,
    })),
  });
});
