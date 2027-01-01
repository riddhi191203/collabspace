import { commentSchema, createDocumentSchema, updateDocumentSchema } from "@collabspace/shared";
import { Router } from "express";
import { z } from "zod";
import { accessibleProjects, authorize, membershipOf, projectAccess, type WorkspaceContext } from "../lib/access";
import { db } from "../lib/core";
import { badRequest, forbidden, notFound } from "../lib/errors";
import { emit } from "../lib/events";
import { body, ok, param } from "../lib/http";
import { notify } from "../lib/notify";
import { accessChanged } from "../realtime/access-bus";

/**
 * Workspace documents are open to members; project documents follow project access.
 * Returns whether the caller may write, or null when the document must stay invisible.
 */
export async function documentAccess(ctx: WorkspaceContext, documentId: string) {
  const doc = await db.document.findFirst({ where: { id: documentId, workspaceId: ctx.workspaceId, deletedAt: null } });
  if (!doc) return null;
  if (!doc.projectId) return ctx.role === "GUEST" ? null : { doc, canWrite: true };
  const role = (await accessibleProjects(ctx)).get(doc.projectId);
  return role ? { doc, canWrite: role === "LEAD" || role === "EDITOR" } : null;
}

async function requireDocument(ctx: WorkspaceContext, id: string, write = false) {
  const access = await documentAccess(ctx, id);
  if (!access) throw notFound("Document");
  const archived = (await db.workspace.findUniqueOrThrow({ where: { id: ctx.workspaceId } })).archivedAt;
  if (write && (!access.canWrite || archived)) throw forbidden("You have read-only access to this document");
  return access;
}

export const documentRouter = Router({ mergeParams: true });

documentRouter.get("/documents", async (req, res) => {
  const ctx = req.ws!;
  const projects = [...(await accessibleProjects(ctx)).keys()];
  const rows = await db.document.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      deletedAt: null,
      OR: [{ projectId: { in: projects } }, ...(ctx.role === "GUEST" ? [] : [{ projectId: null }])],
    },
    select: {
      id: true,
      title: true,
      projectId: true,
      parentId: true,
      updatedAt: true,
      favorites: { where: { userId: ctx.userId } },
    },
    orderBy: { title: "asc" },
    take: 500,
  });
  ok(
    res,
    rows.map(({ favorites, ...d }) => ({ ...d, favorite: favorites.length > 0 })),
  );
});

documentRouter.post("/documents", async (req, res) => {
  const ctx = authorize(req, "document:create");
  const input = body(req, createDocumentSchema);
  if (input.projectId) await projectAccess(ctx, input.projectId, "task:create");
  let projectId = input.projectId;
  if (input.parentId) projectId = (await requireDocument(ctx, input.parentId, true)).doc.projectId; // children inherit
  if ((await db.document.count({ where: { workspaceId: ctx.workspaceId, deletedAt: null } })) >= 500)
    throw badRequest("A workspace holds at most 500 documents");
  const doc = await db.document.create({
    data: {
      workspaceId: ctx.workspaceId,
      title: input.title || "Untitled",
      projectId,
      parentId: input.parentId,
      createdById: ctx.userId,
    },
  });
  await db.$transaction((tx) =>
    emit(tx, { workspaceId: ctx.workspaceId, projectId, type: "document.created", entityId: doc.id }),
  );
  ok(res, { id: doc.id }, 201);
});

documentRouter.get("/documents/:documentId", async (req, res) => {
  const ctx = req.ws!;
  const { doc, canWrite } = await requireDocument(ctx, param(req, "documentId"));
  const [comments, versions, favorite] = await Promise.all([
    db.comment.findMany({ where: { documentId: doc.id }, orderBy: { createdAt: "asc" }, take: 200 }),
    db.documentVersion.findMany({
      where: { documentId: doc.id },
      select: { id: true, authorId: true, createdAt: true, text: true },
      orderBy: { createdAt: "desc" },
    }),
    db.documentFavorite.findUnique({ where: { documentId_userId: { documentId: doc.id, userId: ctx.userId } } }),
  ]);
  const { state: _state, text: _text, ...meta } = doc;
  ok(res, {
    ...meta,
    canWrite,
    favorite: !!favorite,
    comments,
    versions: versions.map((v) => ({ ...v, text: v.text.slice(0, 300) })),
  });
});

documentRouter.patch("/documents/:documentId", async (req, res) => {
  const ctx = req.ws!;
  const { doc } = await requireDocument(ctx, param(req, "documentId"), true);
  const input = body(req, updateDocumentSchema);
  if (input.parentId) {
    let cursor: string | null = input.parentId;
    for (let depth = 0; cursor; depth++) {
      if (cursor === doc.id || depth > 20) throw badRequest("A document cannot contain itself");
      const parent: { doc: { parentId: string | null; projectId: string | null } } = await requireDocument(
        ctx,
        cursor,
        true,
      );
      if (parent.doc.projectId !== doc.projectId) throw badRequest("Documents can only nest within the same project");
      cursor = parent.doc.parentId;
    }
  }
  await db.document.update({ where: { id: doc.id }, data: input });
  await db.$transaction((tx) =>
    emit(tx, { workspaceId: ctx.workspaceId, projectId: doc.projectId, type: "document.updated", entityId: doc.id }),
  );
  ok(res, { saved: true });
});

documentRouter.delete("/documents/:documentId", async (req, res) => {
  const ctx = req.ws!;
  const { doc } = await requireDocument(ctx, param(req, "documentId"), true);
  if (ctx.role === "GUEST") throw forbidden();
  await db.$transaction(async (tx) => {
    await tx.document.updateMany({ where: { parentId: doc.id }, data: { parentId: doc.parentId } });
    await tx.document.update({ where: { id: doc.id }, data: { deletedAt: new Date() } });
    await emit(tx, {
      workspaceId: ctx.workspaceId,
      projectId: doc.projectId,
      type: "document.deleted",
      entityId: doc.id,
    });
  });
  accessChanged(ctx.workspaceId);
  ok(res, { deleted: true });
});

documentRouter.put("/documents/:documentId/favorite", async (req, res) => {
  const { doc } = await requireDocument(req.ws!, param(req, "documentId"));
  const { favorite } = body(req, z.strictObject({ favorite: z.boolean() }));
  const key = { documentId: doc.id, userId: req.ws!.userId };
  if (favorite) await db.documentFavorite.createMany({ data: [key], skipDuplicates: true });
  else await db.documentFavorite.deleteMany({ where: key });
  ok(res, { favorite });
});

/** The client applies a stored version as new edits, so restoring never erases history. */
documentRouter.get("/documents/:documentId/versions/:versionId", async (req, res) => {
  const { doc } = await requireDocument(req.ws!, param(req, "documentId"), true);
  const version = await db.documentVersion.findFirst({ where: { id: param(req, "versionId"), documentId: doc.id } });
  if (!version) throw notFound("Version");
  ok(res, { state: Buffer.from(version.state).toString("base64") });
});

documentRouter.post("/documents/:documentId/comments", async (req, res) => {
  const ctx = req.ws!;
  const { doc } = await requireDocument(ctx, param(req, "documentId"));
  const input = body(req, commentSchema);
  await db.$transaction(async (tx) => {
    const comment = await tx.comment.create({
      data: { workspaceId: ctx.workspaceId, documentId: doc.id, authorId: ctx.userId, body: input.body },
    });
    const mentioned = [];
    for (const userId of input.mentionIds) {
      const member = await membershipOf(userId, ctx.workspaceId);
      if (member && (await documentAccess(member, doc.id))) mentioned.push(userId);
    }
    await notify(tx, {
      workspaceId: ctx.workspaceId,
      userIds: mentioned,
      actorId: ctx.userId,
      kind: "mention",
      title: `${req.auth!.name} mentioned you in "${doc.title}"`,
      link: `/w/${ctx.workspaceId}/documents/${doc.id}`,
      dedupeKey: `mention:${comment.id}`,
    });
    await emit(tx, {
      workspaceId: ctx.workspaceId,
      projectId: doc.projectId,
      type: "document.updated",
      entityId: doc.id,
    });
  });
  ok(res, { added: true }, 201);
});
