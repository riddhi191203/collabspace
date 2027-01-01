import type { Prisma, Tx } from "@collabspace/database";
import { EVENT_VERSION, type DomainEvent } from "@collabspace/shared";
import { db, log } from "./core";

export interface EventInput {
  workspaceId: string;
  type: string;
  entityId: string;
  projectId?: string | null;
  channelId?: string | null;
  actorId?: string | null;
}

type Listener = (e: DomainEvent) => void;
const listeners = new Set<Listener>();
export const onDomainEvent = (fn: Listener) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** Written in the same transaction as the change, so an event exists if and only if the change committed. */
export async function emit(tx: Tx, e: EventInput) {
  await tx.outboxEvent.create({ data: e });
}

export async function activity(
  tx: Tx,
  a: {
    workspaceId: string;
    actorId: string | null;
    verb: string;
    projectId?: string | null;
    taskId?: string | null;
    detail?: Prisma.InputJsonValue;
  },
) {
  await tx.activityEvent.create({ data: a });
}

let draining: Promise<void> | null = null;
let again = false;

/** Publishes committed events in order. Safe to call often; concurrent calls coalesce. */
export function flushOutbox(): Promise<void> {
  if (draining) {
    again = true;
    return draining;
  }
  draining = (async () => {
    do {
      again = false;
      const rows = await db.outboxEvent.findMany({ where: { publishedAt: null }, orderBy: { seq: "asc" }, take: 200 });
      if (!rows.length) continue;
      for (const r of rows) {
        const event: DomainEvent = {
          seq: r.seq,
          v: EVENT_VERSION,
          type: r.type,
          workspaceId: r.workspaceId,
          projectId: r.projectId,
          channelId: r.channelId,
          entityId: r.entityId,
          actorId: r.actorId,
          at: r.createdAt.toISOString(),
        };
        for (const fn of listeners) fn(event);
      }
      await db.outboxEvent.updateMany({
        where: { seq: { in: rows.map((r) => r.seq) } },
        data: { publishedAt: new Date() },
      });
      if (rows.length === 200) again = true;
    } while (again);
  })()
    .catch((err) => log.error({ err }, "outbox flush failed"))
    .finally(() => (draining = null));
  return draining;
}
