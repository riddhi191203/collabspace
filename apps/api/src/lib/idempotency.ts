import type { RequestHandler } from "express";
import { db } from "./core";
import { conflict } from "./errors";

/**
 * Replays the stored response when a client retries a write with the same `Idempotency-Key`,
 * which offline sync does after a dropped connection.
 */
export const idempotent: RequestHandler = async (req, res, next) => {
  const key = req.get("idempotency-key");
  if (!key) return next();
  const id = { userId: req.auth!.userId, key: `${req.method} ${req.baseUrl}${req.path} ${key}`.slice(0, 300) };
  const claimed = await db.idempotencyRecord.createMany({
    data: [{ ...id, status: 0, response: {} }],
    skipDuplicates: true,
  });
  if (!claimed.count) {
    const prior = await db.idempotencyRecord.findUnique({ where: { userId_key: id } });
    if (!prior || prior.status === 0)
      throw conflict("This request is already being processed", undefined, "IN_PROGRESS");
    return void res.status(prior.status).json(prior.response);
  }
  const send = res.json.bind(res);
  res.json = (payload) => {
    // Only successful outcomes are remembered; a failed attempt may be retried.
    const done =
      res.statusCode < 300
        ? db.idempotencyRecord.update({
            where: { userId_key: id },
            data: { status: res.statusCode, response: payload },
          })
        : db.idempotencyRecord.delete({ where: { userId_key: id } });
    void done.catch(() => {}).finally(() => send(payload));
    return res;
  };
  next();
};
