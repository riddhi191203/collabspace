import { githubLinkSchema, shareLinkSchema, toDay } from "@collabspace/shared";
import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { audit, authorize, projectAccess } from "../lib/access";
import { db } from "../lib/core";
import { decrypt, encrypt, hmac, randomToken, safeEqual, sha256 } from "../lib/crypto";
import { env } from "../lib/env";
import { conflict, notFound, unauthorized } from "../lib/errors";
import { emit } from "../lib/events";
import { body, ok, param } from "../lib/http";
import { updateTask } from "./task-service";

export const externalRouter = Router({ mergeParams: true });

// ---- GitHub (webhooks only: no access token, so no private repository data is ever pulled) ----

externalRouter.get("/integrations", async (req, res) => {
  const { workspaceId } = authorize(req, "integration:manage");
  const rows = await db.integration.findMany({ where: { workspaceId } });
  ok(
    res,
    rows.map(({ secretCipher: _s, ...r }) => ({ ...r, webhookPath: `/api/v1/webhooks/github/${r.id}` })),
  );
});

externalRouter.post("/integrations", async (req, res) => {
  const ctx = authorize(req, "integration:manage");
  const input = body(req, githubLinkSchema);
  await projectAccess(ctx, input.projectId, "project:update");
  if (
    await db.integration.findUnique({ where: { workspaceId_repo: { workspaceId: ctx.workspaceId, repo: input.repo } } })
  )
    throw conflict("That repository is already linked");
  const secret = randomToken(24);
  const row = await db.integration.create({
    data: { ...input, workspaceId: ctx.workspaceId, secretCipher: encrypt(secret) },
  });
  await audit(req, "integration.created", input.repo);
  // Shown once; only the encrypted form is stored.
  ok(res, { id: row.id, secret, webhookPath: `/api/v1/webhooks/github/${row.id}` }, 201);
});

externalRouter.delete("/integrations/:id", async (req, res) => {
  const ctx = authorize(req, "integration:manage");
  const { count } = await db.integration.deleteMany({ where: { id: param(req, "id"), workspaceId: ctx.workspaceId } });
  if (!count) throw notFound("Integration");
  await audit(req, "integration.removed", param(req, "id"));
  ok(res, { deleted: true });
});

// ---- public roadmaps ----

externalRouter.get("/projects/:projectId/shares", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "share:manage");
  const rows = await db.shareLink.findMany({
    where: { projectId: project.id, revokedAt: null },
    orderBy: { createdAt: "desc" },
  });
  ok(
    res,
    rows.map((r) => ({ id: r.id, fields: r.fields, expiresAt: r.expiresAt, createdAt: r.createdAt })),
  );
});

externalRouter.post("/projects/:projectId/shares", async (req, res) => {
  const ctx = req.ws!;
  const { project } = await projectAccess(ctx, param(req, "projectId"), "share:manage");
  const input = body(req, shareLinkSchema);
  const token = randomToken(32);
  await db.shareLink.create({
    data: {
      workspaceId: ctx.workspaceId,
      projectId: project.id,
      tokenHash: sha256(token),
      fields: input.fields,
      createdById: ctx.userId,
      expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null,
    },
  });
  await audit(req, "share.created", project.id);
  ok(res, { url: `${env.APP_URL}/share/${token}` }, 201);
});

externalRouter.delete("/projects/:projectId/shares/:shareId", async (req, res) => {
  const { project } = await projectAccess(req.ws!, param(req, "projectId"), "share:manage");
  const { count } = await db.shareLink.updateMany({
    where: { id: param(req, "shareId"), projectId: project.id },
    data: { revokedAt: new Date() },
  });
  if (!count) throw notFound("Share link");
  await audit(req, "share.revoked", project.id);
  ok(res, { revoked: true });
});

export const publicRouter = Router();

publicRouter.get(
  "/public/roadmap/:token",
  rateLimit({ windowMs: 60_000, limit: 60, legacyHeaders: false }),
  async (req, res) => {
    const link = await db.shareLink.findUnique({ where: { tokenHash: sha256(param(req, "token")) } });
    if (!link || link.revokedAt || (link.expiresAt && link.expiresAt < new Date())) throw notFound("This shared page");
    const project = await db.project.findFirst({
      where: { id: link.projectId, workspaceId: link.workspaceId, archivedAt: null },
      include: {
        statuses: { orderBy: { position: "asc" } },
        milestones: { orderBy: { dueDate: "asc" } },
        tasks: { where: { deletedAt: null, parentId: null }, orderBy: { position: "asc" }, take: 300 },
      },
    });
    if (!project) throw notFound("This shared page");
    const show = (f: string) => link.fields.includes(f);
    // An explicit allow-list: nothing is included unless the link's creator selected it.
    res.set("cache-control", "no-store");
    ok(res, {
      name: project.name,
      description: show("description") ? project.description : null,
      columns: project.statuses
        .filter((s) => s.category !== "CANCELLED")
        .map((s) => ({
          name: show("status") ? s.name : "Items",
          tasks: project.tasks
            .filter((t) => t.statusId === s.id)
            .map((t) => ({
              title: t.title,
              priority: show("priority") ? t.priority : null,
              dueDate: show("dueDate") && t.dueDate ? toDay(t.dueDate) : null,
            })),
        })),
      milestones: show("milestones")
        ? project.milestones.map((m) => ({ name: m.name, dueDate: toDay(m.dueDate), done: m.done }))
        : [],
    });
  },
);

// ---- inbound webhook (no session: authenticated by HMAC over the raw body) ----

export const webhookRouter = Router();

interface GithubPayload {
  repository?: { full_name?: string };
  action?: string;
  pull_request?: {
    title: string;
    html_url: string;
    number: number;
    state: string;
    merged?: boolean;
    body?: string | null;
    head: { ref: string };
  };
  issue?: { title: string; html_url: string; number: number; state: string; body?: string | null };
  commits?: { message: string; url: string; id: string }[];
}

webhookRouter.post(
  "/webhooks/github/:id",
  express.raw({ type: "application/json", limit: "1mb" }),
  async (req, res) => {
    const integration = await db.integration.findUnique({ where: { id: param(req, "id") } });
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const signature = req.get("x-hub-signature-256") ?? "";
    if (!integration || !safeEqual(signature, `sha256=${hmac(decrypt(integration.secretCipher), raw)}`))
      throw unauthorized("Bad signature");
    const delivery = req.get("x-github-delivery");
    if (!delivery) throw unauthorized("Missing delivery id");
    const fresh = await db.webhookDelivery.createMany({
      data: [{ id: `${integration.id}:${delivery}` }],
      skipDuplicates: true,
    });
    if (!fresh.count) return ok(res, { duplicate: true });

    const payload = JSON.parse(raw.toString("utf8")) as GithubPayload;
    if (payload.repository?.full_name?.toLowerCase() !== integration.repo.toLowerCase())
      return ok(res, { ignored: true });

    const items: {
      kind: string;
      title: string;
      url: string;
      state: string;
      ref: string;
      text: string;
      merged?: boolean;
    }[] = [];
    const pr = payload.pull_request;
    if (pr)
      items.push({
        kind: "pull_request",
        title: pr.title,
        url: pr.html_url,
        state: pr.merged ? "merged" : pr.state,
        ref: `#${pr.number}`,
        text: `${pr.title} ${pr.head.ref} ${pr.body ?? ""}`,
        merged: pr.merged,
      });
    const issue = payload.issue;
    if (issue)
      items.push({
        kind: "issue",
        title: issue.title,
        url: issue.html_url,
        state: issue.state,
        ref: `#${issue.number}`,
        text: `${issue.title} ${issue.body ?? ""}`,
      });
    for (const c of payload.commits?.slice(0, 50) ?? [])
      items.push({
        kind: "commit",
        title: c.message.split("\n")[0]!.slice(0, 200),
        url: c.url,
        state: "pushed",
        ref: c.id.slice(0, 7),
        text: c.message,
      });

    const project = await db.project.findUniqueOrThrow({ where: { id: integration.projectId } });
    let linked = 0;
    for (const item of items) {
      if (!item.url.startsWith("https://github.com/")) continue;
      const numbers = new Set(
        [...item.text.matchAll(new RegExp(`\\b${project.key}-(\\d{1,7})\\b`, "gi"))].map((m) => Number(m[1])),
      );
      // Only tasks in the linked project can be referenced.
      const tasks = await db.task.findMany({
        where: { projectId: project.id, number: { in: [...numbers] }, deletedAt: null },
      });
      for (const task of tasks) {
        const { text: _t, merged, ...data } = item;
        await db.$transaction(async (tx) => {
          await tx.taskLink.upsert({
            where: { taskId_url: { taskId: task.id, url: item.url } },
            create: { ...data, taskId: task.id },
            update: { state: data.state, title: data.title },
          });
          await emit(tx, {
            workspaceId: integration.workspaceId,
            projectId: project.id,
            type: "task.updated",
            entityId: task.id,
          });
          if (merged && integration.closeOnMerge) {
            const doneStatus = await tx.status.findFirst({
              where: { projectId: project.id, category: "DONE" },
              orderBy: { position: "asc" },
            });
            if (doneStatus && doneStatus.id !== task.statusId)
              await updateTask(tx, {
                workspaceId: integration.workspaceId,
                taskId: task.id,
                actorId: null,
                patch: { version: task.version, statusId: doneStatus.id, reason: `Merged ${item.ref}` },
              });
          }
        });
        linked++;
      }
    }
    ok(res, { linked });
  },
);
