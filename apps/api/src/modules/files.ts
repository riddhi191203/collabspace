import type { Attachment } from "@collabspace/database";
import { Router, type Request, type Response } from "express";
import multer from "multer";
import { projectAccess, taskAccess, type WorkspaceContext } from "../lib/access";
import { requireAuth } from "../lib/auth";
import { db } from "../lib/core";
import { randomToken } from "../lib/crypto";
import { badRequest, forbidden, notFound } from "../lib/errors";
import { emit } from "../lib/events";
import { ok, param, query } from "../lib/http";
import { storage } from "../lib/storage";
import { channelAccess } from "./messaging";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** Extension → MIME and, where the format has one, the magic bytes the content must start with. */
const ALLOWED: Record<string, { mime: string; magic?: number[] }> = {
  png: { mime: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  jpg: { mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  jpeg: { mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  gif: { mime: "image/gif", magic: [0x47, 0x49, 0x46, 0x38] },
  webp: { mime: "image/webp", magic: [0x52, 0x49, 0x46, 0x46] },
  pdf: { mime: "application/pdf", magic: [0x25, 0x50, 0x44, 0x46] },
  zip: { mime: "application/zip", magic: [0x50, 0x4b] },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: [0x50, 0x4b] },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", magic: [0x50, 0x4b] },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", magic: [0x50, 0x4b] },
  txt: { mime: "text/plain" },
  md: { mime: "text/markdown" },
  csv: { mime: "text/csv" },
  json: { mime: "application/json" },
};

export function inspectFile(originalName: string, data: Buffer) {
  const name = originalName.replace(/[\u0000-\u001f\u007f/\\]/g, "_").slice(-150) || "file";
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  const type = ALLOWED[ext];
  if (!type) throw badRequest(`Files of type .${ext || "unknown"} are not allowed`);
  if (type.magic ? !type.magic.every((b, i) => data[i] === b) : data.includes(0))
    throw badRequest("The file content does not match its extension");
  return { name, mime: type.mime };
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5 } });

export const fileRouter = Router({ mergeParams: true });

/** Resolves what a file hangs off and proves the caller may add to (or read from) it. */
async function target(ctx: WorkspaceContext, ids: Partial<Attachment>, write: boolean) {
  if (ids.taskId)
    return {
      taskId: ids.taskId,
      projectId: (await taskAccess(ctx, ids.taskId, write ? "file:upload" : "project:view")).projectId,
    };
  if (ids.messageId) {
    const message = await db.message.findFirst({
      where: { id: ids.messageId, channel: { workspaceId: ctx.workspaceId }, deletedAt: null },
    });
    if (!message) throw notFound("Message");
    await channelAccess(ctx, message.channelId);
    if (write && message.authorId !== ctx.userId) throw forbidden("You can only attach files to your own messages");
    return { messageId: message.id };
  }
  if (ids.documentId) {
    const doc = await db.document.findFirst({
      where: { id: ids.documentId, workspaceId: ctx.workspaceId, deletedAt: null },
    });
    if (!doc) throw notFound("Document");
    if (doc.projectId) await projectAccess(ctx, doc.projectId, write ? "file:upload" : "project:view");
    else if (ctx.role === "GUEST") throw notFound("Document");
    return { documentId: doc.id };
  }
  if (ids.projectId) {
    await projectAccess(ctx, ids.projectId, write ? "file:upload" : "project:view");
    return { projectId: ids.projectId };
  }
  throw badRequest("Say what this file belongs to");
}

const pick = (req: Request) => ({
  taskId: query(req, "taskId"),
  messageId: query(req, "messageId"),
  documentId: query(req, "documentId"),
  projectId: query(req, "projectId"),
});

fileRouter.post("/files", async (req, res, next) => {
  if (req.auth!.isDemo) throw forbidden("Uploads are disabled for demo accounts");
  const ctx = req.ws!;
  const owner = await target(ctx, pick(req), true); // authorize before reading the body
  upload.single("file")(req, res, async (err: unknown) => {
    try {
      if (err) throw badRequest(err instanceof multer.MulterError ? "The file is larger than 10 MB" : "Upload failed");
      if (!req.file) throw badRequest("Choose a file");
      // multer decodes names as latin1; restore UTF-8.
      const meta = inspectFile(Buffer.from(req.file.originalname, "latin1").toString("utf8"), req.file.buffer);
      const [used, ws] = await Promise.all([
        db.attachment.aggregate({ where: { workspaceId: ctx.workspaceId }, _sum: { size: true } }),
        db.workspace.findUniqueOrThrow({ where: { id: ctx.workspaceId } }),
      ]);
      if ((used._sum.size ?? 0) + req.file.size > Number(ws.storageQuotaBytes))
        throw forbidden("This workspace is out of storage");
      const storageKey = `${ctx.workspaceId}/${randomToken(24)}`;
      await storage.put(storageKey, req.file.buffer, meta.mime);
      const file = await db.attachment.create({
        data: {
          ...owner,
          ...meta,
          size: req.file.size,
          storageKey,
          workspaceId: ctx.workspaceId,
          uploaderId: ctx.userId,
        },
      });
      if (file.taskId)
        await db.$transaction((tx) =>
          emit(tx, {
            workspaceId: ctx.workspaceId,
            projectId: file.projectId,
            type: "task.updated",
            entityId: file.taskId!,
            actorId: ctx.userId,
          }),
        );
      ok(res, { id: file.id, name: file.name, size: file.size, mime: file.mime }, 201);
    } catch (e) {
      next(e);
    }
  });
});

function send(res: Response, data: Buffer, name: string, mime: string) {
  const inline = mime.startsWith("image/");
  res.set({
    "content-type": mime,
    "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
    "content-security-policy": "default-src 'none'; sandbox",
    "cache-control": "private, max-age=300",
    "x-content-type-options": "nosniff",
  });
  res.send(data);
}

const fileOf = async (ctx: WorkspaceContext, id: string) => {
  const file = await db.attachment.findFirst({ where: { id, workspaceId: ctx.workspaceId } });
  if (!file) throw notFound("File");
  return file;
};

/** Files attached to the project as a whole, not to one of its tasks, documents or messages. */
fileRouter.get("/projects/:projectId/files", async (req, res) => {
  const ctx = req.ws!;
  const { project } = await projectAccess(ctx, param(req, "projectId"), "project:view");
  const files = await db.attachment.findMany({
    where: { workspaceId: ctx.workspaceId, projectId: project.id, taskId: null, messageId: null, documentId: null },
    orderBy: { createdAt: "desc" },
  });
  ok(
    res,
    files.map((f) => ({ id: f.id, name: f.name, size: f.size, mime: f.mime, createdAt: f.createdAt })),
  );
});

fileRouter.get("/files/:fileId", async (req, res) => {
  const file = await fileOf(req.ws!, param(req, "fileId"));
  await target(req.ws!, file, false);
  send(res, await storage.get(file.storageKey), file.name, file.mime);
});

fileRouter.delete("/files/:fileId", async (req, res) => {
  const ctx = req.ws!;
  const file = await fileOf(ctx, param(req, "fileId"));
  await target(ctx, file, false);
  if (file.uploaderId !== ctx.userId && !["OWNER", "ADMIN"].includes(ctx.role))
    throw forbidden("You can only delete your own uploads");
  await db.attachment.delete({ where: { id: file.id } });
  await storage.remove(file.storageKey);
  ok(res, { deleted: true });
});

// ---- profile pictures ----

export const avatarRouter = Router();

avatarRouter.post("/auth/avatar", requireAuth, upload.single("file"), async (req, res) => {
  if (req.auth!.isDemo) throw forbidden("Uploads are disabled for demo accounts");
  if (!req.file) throw badRequest("Choose an image");
  const meta = inspectFile(req.file.originalname, req.file.buffer);
  if (!meta.mime.startsWith("image/") || req.file.size > 1024 * 1024)
    throw badRequest("Use a PNG, JPEG, GIF or WebP under 1 MB");
  const user = await db.user.findUniqueOrThrow({ where: { id: req.auth!.userId } });
  const key = `avatars/${randomToken(24)}.${meta.mime.split("/")[1]}`;
  await storage.put(key, req.file.buffer, meta.mime);
  await db.user.update({ where: { id: user.id }, data: { avatarKey: key } });
  if (user.avatarKey) await storage.remove(user.avatarKey);
  ok(res, { saved: true }, 201);
});

avatarRouter.get("/avatars/:userId", requireAuth, async (req, res) => {
  const userId = param(req, "userId");
  // Visible only to yourself and to people who share a workspace with you.
  const shared =
    userId === req.auth!.userId ||
    (await db.membership.findFirst({
      where: { userId, workspace: { members: { some: { userId: req.auth!.userId } } } },
    }));
  const user = shared ? await db.user.findUnique({ where: { id: userId } }) : null;
  if (!user?.avatarKey) throw notFound("Picture");
  send(res, await storage.get(user.avatarKey), "avatar", `image/${user.avatarKey.split(".").pop()}`);
});
