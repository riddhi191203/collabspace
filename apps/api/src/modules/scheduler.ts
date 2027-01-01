import { addDays, toDay } from "@collabspace/shared";
import { projectAudience } from "../lib/access";
import { db } from "../lib/core";
import { enqueue } from "../lib/jobs";
import { notify } from "../lib/notify";

/** Deadline reminders, due-date automation triggers and retention. Dedupe keys make reruns harmless. */
export async function runSchedule(now = new Date()) {
  const today = toDay(now);
  const tasks = await db.task.findMany({
    where: {
      deletedAt: null,
      dueDate: { lte: new Date(`${addDays(today, 1)}T00:00:00Z`), gte: new Date(`${addDays(today, -30)}T00:00:00Z`) },
      status: { category: { notIn: ["DONE", "CANCELLED"] } },
      project: { archivedAt: null },
    },
    include: { assignees: true },
    take: 2000,
  });
  for (const t of tasks) {
    const due = toDay(t.dueDate!);
    const overdue = due < today;
    const audience = await projectAudience(t.workspaceId, t.projectId);
    await db.$transaction(async (tx) => {
      await notify(tx, {
        workspaceId: t.workspaceId,
        userIds: t.assignees.map((a) => a.userId).filter((id) => audience.has(id)),
        actorId: null,
        kind: "deadline",
        title: `"${t.title}" is ${overdue ? "overdue" : due === today ? "due today" : "due tomorrow"}`,
        link: `/w/${t.workspaceId}/p/${t.projectId}?task=${t.id}`,
        dedupeKey: `${overdue ? "overdue" : "due"}:${t.id}:${due}`,
      });
      const trigger = overdue ? "task.overdue" : "task.due_soon";
      const eventKey = `${trigger}:${t.id}:${due}`;
      await enqueue(
        tx,
        "automation",
        { workspaceId: t.workspaceId, taskId: t.id, trigger, eventKey, depth: 0 },
        { dedupeKey: eventKey },
      );
    });
  }
  // Retention always uses the real clock: `now` only decides which reminders are due.
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
  await db.$transaction([
    db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } }),
    db.authToken.deleteMany({ where: { expiresAt: { lt: ago(1) } } }),
    db.outboxEvent.deleteMany({ where: { publishedAt: { lt: ago(3) } } }),
    db.job.deleteMany({ where: { doneAt: { lt: ago(30) } } }),
    db.idempotencyRecord.deleteMany({ where: { createdAt: { lt: ago(3) } } }),
    db.webhookDelivery.deleteMany({ where: { createdAt: { lt: ago(14) } } }),
    db.activityEvent.deleteMany({ where: { createdAt: { lt: ago(365) } } }),
    db.auditLog.deleteMany({ where: { createdAt: { lt: ago(365) } } }),
  ]);
}
