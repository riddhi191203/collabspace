import type { Prisma, Tx } from "@collabspace/database";
import { db, log } from "./core";

export const MAX_ATTEMPTS = 5;
export type Handler = (payload: never) => Promise<void>;
const handlers = new Map<string, Handler>();
export const registerJob = <T>(kind: string, fn: (payload: T) => Promise<void>) => handlers.set(kind, fn as Handler);

/** Enqueue inside the caller's transaction. A repeated `dedupeKey` is silently ignored. */
export async function enqueue(
  tx: Tx,
  kind: string,
  payload: Prisma.InputJsonValue,
  opts: { dedupeKey?: string; runAt?: Date } = {},
) {
  await tx.job.createMany({
    data: [{ kind, payload, dedupeKey: opts.dedupeKey, runAt: opts.runAt }],
    skipDuplicates: true,
  });
}

/** Claims one due job with SKIP LOCKED so several workers never run the same one. */
async function claim() {
  const rows = await db.$queryRaw<{ id: string; kind: string; payload: unknown; attempts: number }[]>`
    UPDATE "Job" SET "lockedAt" = now() AT TIME ZONE 'UTC', "attempts" = "attempts" + 1
    WHERE "id" = (
      SELECT "id" FROM "Job"
      WHERE "doneAt" IS NULL AND "failedAt" IS NULL AND "runAt" <= now() AT TIME ZONE 'UTC'
        AND ("lockedAt" IS NULL OR "lockedAt" < (now() AT TIME ZONE 'UTC') - interval '5 minutes')
      ORDER BY "runAt" LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "kind", "payload", "attempts"`;
  return rows[0] ?? null;
}

/** Runs due jobs until none are left. Returns how many ran. */
export async function runJobs(limit = 100): Promise<number> {
  let count = 0;
  while (count < limit) {
    const job = await claim();
    if (!job) break;
    count++;
    try {
      const handler = handlers.get(job.kind);
      if (!handler) throw new Error(`No handler for job kind ${job.kind}`);
      await handler(job.payload as never);
      await db.job.update({ where: { id: job.id }, data: { doneAt: new Date(), lockedAt: null } });
    } catch (err) {
      const exhausted = job.attempts >= MAX_ATTEMPTS;
      log.warn({ err, job: job.kind, attempts: job.attempts }, exhausted ? "job failed permanently" : "job will retry");
      await db.job.update({
        where: { id: job.id },
        data: {
          lockedAt: null,
          lastError: String(err).slice(0, 500),
          failedAt: exhausted ? new Date() : null,
          runAt: new Date(Date.now() + 2 ** job.attempts * 5000),
        },
      });
    }
  }
  return count;
}
