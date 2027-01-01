import { pushEndpointSchema, pushSubscriptionSchema } from "@collabspace/shared";
import { Router } from "express";
import { requireAuth } from "../lib/auth";
import { db } from "../lib/core";
import { env } from "../lib/env";
import { badRequest, notFound } from "../lib/errors";
import { body, ok } from "../lib/http";
import { isPushEndpoint, pushEnabled } from "../lib/push";

export const pushRouter = Router();

pushRouter.get("/push", requireAuth, async (req, res) => {
  const mine = await db.pushSubscription.findMany({
    where: { sessionId: req.auth!.sessionId },
    select: { endpoint: true },
  });
  ok(res, { key: pushEnabled() ? env.VAPID_PUBLIC_KEY! : null, endpoints: mine.map((s) => s.endpoint) });
});

pushRouter.post("/push", requireAuth, async (req, res) => {
  if (!pushEnabled()) throw notFound("Route");
  const { endpoint, keys } = body(req, pushSubscriptionSchema);
  if (!isPushEndpoint(endpoint)) throw badRequest("That push service is not supported");
  const data = { userId: req.auth!.userId, sessionId: req.auth!.sessionId, ...keys };
  await db.pushSubscription.upsert({ where: { endpoint }, create: { endpoint, ...data }, update: data });
  ok(res, { subscribed: true }, 201);
});

pushRouter.delete("/push", requireAuth, async (req, res) => {
  const { endpoint } = body(req, pushEndpointSchema);
  await db.pushSubscription.deleteMany({ where: { endpoint, userId: req.auth!.userId } });
  ok(res, { subscribed: false });
});
