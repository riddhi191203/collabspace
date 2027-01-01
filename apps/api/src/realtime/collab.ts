import { Hocuspocus } from "@hocuspocus/server";
import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer } from "ws";
import * as Y from "yjs";
import { membershipOf } from "../lib/access";
import { loadSession } from "../lib/auth";
import { db, log } from "../lib/core";
import { readTicket } from "../lib/crypto";
import { env } from "../lib/env";
import { documentAccess } from "../modules/documents";
import { onAccessChanged } from "./access-bus";

interface Ctx {
  userId: string;
  sessionId: string;
  workspaceId: string;
}

const VERSION_INTERVAL = 10 * 60_000;
const MAX_VERSIONS = 30;
const MAX_STATE_BYTES = 2 * 1024 * 1024;

function plainText(doc: Y.Doc): string {
  const out: string[] = [];
  const walk = (node: Y.XmlElement | Y.XmlFragment | Y.XmlText) => {
    if (node instanceof Y.XmlText)
      out.push(
        node
          .toDelta()
          .map((d: { insert?: unknown }) => (typeof d.insert === "string" ? d.insert : ""))
          .join(""),
      );
    else {
      for (const child of node.toArray()) walk(child as Y.XmlElement);
      out.push("\n");
    }
  };
  walk(doc.getXmlFragment("default"));
  return out
    .join("")
    .replace(/\n{2,}/g, "\n")
    .trim()
    .slice(0, 100_000);
}

async function authorizeDocument(userId: string, documentId: string) {
  const doc = await db.document.findUnique({ where: { id: documentId }, select: { workspaceId: true } });
  const member = doc ? await membershipOf(userId, doc.workspaceId) : null;
  const access = member ? await documentAccess(member, documentId) : null;
  if (!doc || !access) return null;
  const ws = await db.workspace.findUniqueOrThrow({ where: { id: doc.workspaceId } });
  return { workspaceId: doc.workspaceId, canWrite: access.canWrite && !ws.archivedAt };
}

export function attachCollaboration(server: HttpServer) {
  const hocuspocus = new Hocuspocus<Ctx>({
    debounce: 1500,
    maxDebounce: 8000,
    quiet: true,

    async onAuthenticate({ token, documentName, connectionConfig }) {
      const sessionId = readTicket(token);
      const auth = sessionId ? await loadSession({ id: sessionId }) : null;
      const access = auth ? await authorizeDocument(auth.userId, documentName) : null;
      if (!auth || !access) throw new Error("unauthorized");
      connectionConfig.readOnly = !access.canWrite;
      return { userId: auth.userId, sessionId: auth.sessionId, workspaceId: access.workspaceId };
    },

    async onLoadDocument({ document, documentName }) {
      const row = await db.document.findUnique({ where: { id: documentName }, select: { state: true } });
      if (row?.state) Y.applyUpdate(document, row.state);
    },

    async onStoreDocument({ document, documentName, lastContext }) {
      // Encoding the whole state compacts the incremental update history into one snapshot.
      const state = Y.encodeStateAsUpdate(document);
      if (state.byteLength > MAX_STATE_BYTES) return void log.warn({ documentName }, "document too large to save");
      const text = plainText(document);
      const saved = await db.document.updateMany({
        where: { id: documentName, deletedAt: null },
        data: { state: new Uint8Array(state), text },
      });
      if (!saved.count) return;
      const latest = await db.documentVersion.findFirst({
        where: { documentId: documentName },
        orderBy: { createdAt: "desc" },
      });
      if (latest && (latest.text === text || Date.now() - latest.createdAt.getTime() < VERSION_INTERVAL)) return;
      await db.documentVersion.create({
        data: { documentId: documentName, authorId: lastContext?.userId, state: new Uint8Array(state), text },
      });
      const old = await db.documentVersion.findMany({
        where: { documentId: documentName },
        orderBy: { createdAt: "desc" },
        skip: MAX_VERSIONS,
        select: { id: true },
      });
      if (old.length) await db.documentVersion.deleteMany({ where: { id: { in: old.map((v) => v.id) } } });
    },
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_STATE_BYTES + 65_536 });
  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (req.url?.startsWith("/socket.io")) return; // handled by Socket.IO
    if (!req.url?.startsWith("/collab")) return void socket.destroy();
    const origin = req.headers.origin;
    if (origin && origin !== new URL(env.APP_URL).origin) return void socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => {
      const headers = new Headers(
        Object.entries(req.headers).flatMap(([k, v]) => (typeof v === "string" ? [[k, v] as [string, string]] : [])),
      );
      const connection = hocuspocus.handleConnection(ws, new Request(`http://localhost${req.url}`, { headers }));
      ws.on("message", (data: Buffer) => connection.handleMessage(new Uint8Array(data)));
      ws.on("close", (code, reason) => connection.handleClose({ code, reason: reason.toString() }));
      ws.on("pong", () => connection.touch());
      ws.on("error", (err) => log.warn({ err }, "collaboration socket error"));
    });
  };
  server.on("upgrade", onUpgrade);

  /** Re-checks every open editing session; closes those that lost access or write permission. */
  async function revalidate(workspaceId?: string) {
    for (const [name, document] of hocuspocus.documents) {
      for (const connection of document.getConnections()) {
        const ctx = connection.context as Ctx;
        if (workspaceId && ctx.workspaceId !== workspaceId) continue;
        const session = await loadSession({ id: ctx.sessionId });
        const access = session ? await authorizeDocument(ctx.userId, name) : null;
        if (!access) connection.close({ code: 4403, reason: "Access revoked" });
        else connection.readOnly = !access.canWrite;
      }
    }
  }
  const run = (id?: string) =>
    void revalidate(id).catch((err) => log.error({ err }, "collaboration revalidation failed"));
  const off = onAccessChanged(run);
  const sweep = setInterval(() => run(), 30_000);
  sweep.unref();

  return {
    hocuspocus,
    async close() {
      off();
      clearInterval(sweep);
      server.off("upgrade", onUpgrade);
      hocuspocus.flushPendingStores();
      hocuspocus.closeConnections();
      wss.close();
    },
  };
}
