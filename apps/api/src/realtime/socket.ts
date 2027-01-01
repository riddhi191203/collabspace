import type { ClientToServer, PresenceUser, ServerToClient } from "@collabspace/shared";
import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { accessibleProjects, membershipOf } from "../lib/access";
import { loadSession, type AuthContext } from "../lib/auth";
import { db, log } from "../lib/core";
import { readTicket } from "../lib/crypto";
import { env } from "../lib/env";
import { onDomainEvent } from "../lib/events";
import { onNotification } from "../lib/notify";
import { visibleChannels } from "../modules/messaging";
import { onAccessChanged } from "./access-bus";

interface Data {
  auth: AuthContext;
  workspaceId?: string;
  focus: string | null;
}
type S = Socket<ClientToServer, ServerToClient, Record<string, never>, Data>;

const room = {
  workspace: (id: string) => `ws:${id}`,
  project: (id: string) => `p:${id}`,
  channel: (id: string) => `c:${id}`,
  user: (id: string) => `u:${id}`,
};

export function attachSocket(server: HttpServer) {
  const io = new Server<ClientToServer, ServerToClient, Record<string, never>, Data>(server, {
    cors: { origin: new URL(env.APP_URL).origin },
    maxHttpBufferSize: 64 * 1024,
    pingInterval: 20_000,
    pingTimeout: 20_000,
    destroyUpgrade: false,
  });

  io.use(async (socket, next) => {
    const sessionId = readTicket(String(socket.handshake.auth?.ticket ?? ""));
    const auth = sessionId ? await loadSession({ id: sessionId }) : null;
    if (!auth) return next(new Error("unauthorized"));
    socket.data.auth = auth;
    socket.data.focus = null;
    next();
  });

  /** Rooms come from the database, never from what the client asks for. */
  async function join(socket: S, workspaceId: string): Promise<boolean> {
    const ctx = await membershipOf(socket.data.auth.userId, workspaceId);
    for (const r of socket.rooms) if (r !== socket.id && !r.startsWith("u:")) await socket.leave(r);
    if (!ctx) return false;
    const [projects, channels] = await Promise.all([accessibleProjects(ctx), visibleChannels(ctx)]);
    await socket.join([
      room.workspace(workspaceId),
      ...[...projects.keys()].map(room.project),
      ...channels.map((c) => room.channel(c.id)),
    ]);
    if (socket.data.focus && !projects.has(socket.data.focus)) socket.data.focus = null;
    return true;
  }

  async function presence(workspaceId: string) {
    const sockets = await io.in(room.workspace(workspaceId)).fetchSockets();
    for (const viewer of sockets) {
      const seen = new Map<string, PresenceUser>();
      for (const s of sockets) {
        // Which project someone is viewing is only shown to people who can see that project.
        const projectId = s.data.focus && viewer.rooms.has(room.project(s.data.focus)) ? s.data.focus : null;
        seen.set(s.data.auth.userId, {
          id: s.data.auth.userId,
          name: s.data.auth.name,
          projectId: projectId ?? seen.get(s.data.auth.userId)?.projectId ?? null,
        });
      }
      viewer.emit("presence", [...seen.values()]);
    }
  }

  io.on("connection", (socket) => {
    void socket.join(room.user(socket.data.auth.userId));
    const safe = (fn: () => Promise<unknown>) => void fn().catch((err) => log.error({ err }, "socket handler failed"));

    socket.on("subscribe", ({ workspaceId, since }, ack) =>
      safe(async () => {
        if (typeof workspaceId !== "string" || typeof ack !== "function") return;
        const previous = socket.data.workspaceId;
        if (!(await join(socket, workspaceId))) return ack({ ok: false, cursor: 0, resync: false });
        socket.data.workspaceId = workspaceId;
        const latest = await db.outboxEvent.aggregate({ where: { workspaceId }, _max: { seq: true } });
        const cursor = latest._max.seq ?? 0;
        // Anything newer than the client's cursor was missed while disconnected.
        ack({ ok: true, cursor, resync: since !== null && since !== cursor });
        if (previous && previous !== workspaceId) await presence(previous);
        await presence(workspaceId);
      }),
    );
    socket.on("focus", ({ projectId }) =>
      safe(async () => {
        if (!socket.data.workspaceId) return;
        socket.data.focus = projectId && socket.rooms.has(room.project(projectId)) ? projectId : null;
        await presence(socket.data.workspaceId);
      }),
    );
    let lastTyping = 0;
    socket.on("typing", ({ projectId, channelId }) => {
      const target = channelId ? room.channel(channelId) : projectId ? room.project(projectId) : null;
      // Only members of a room may speak into it.
      if (!target || !socket.rooms.has(target) || Date.now() - lastTyping < 1000) return;
      lastTyping = Date.now();
      socket.to(target).emit("typing", {
        room: channelId ?? projectId!,
        userId: socket.data.auth.userId,
        name: socket.data.auth.name,
      });
    });
    socket.on("disconnect", () => {
      if (socket.data.workspaceId) safe(() => presence(socket.data.workspaceId!));
    });
  });

  // Revoked or expired sessions are cut off.
  const sweep = setInterval(() => {
    void (async () => {
      for (const s of await io.fetchSockets())
        if (!(await loadSession({ id: s.data.auth.sessionId }))) s.disconnect(true);
    })().catch((err) => log.error({ err }, "session sweep failed"));
  }, 30_000);
  sweep.unref();

  const offs = [
    onDomainEvent((e) => {
      const target = e.channelId
        ? room.channel(e.channelId)
        : e.projectId
          ? room.project(e.projectId)
          : room.workspace(e.workspaceId);
      io.to(target).emit("event", e);
    }),
    onNotification((userId) => io.to(room.user(userId)).emit("notification")),
    onAccessChanged((workspaceId) => {
      void (async () => {
        for (const s of io.sockets.sockets.values()) {
          if (s.data.workspaceId !== workspaceId) continue;
          if (!(await join(s, workspaceId))) {
            s.data.workspaceId = undefined;
            s.emit("revoked", { workspaceId });
          } else
            s.emit("event", {
              seq: 0,
              v: 1,
              type: "access.changed",
              workspaceId,
              projectId: null,
              channelId: null,
              entityId: workspaceId,
              actorId: null,
              at: new Date().toISOString(),
            });
        }
        await presence(workspaceId);
      })().catch((err) => log.error({ err }, "access refresh failed"));
    }),
  ];

  return {
    io,
    close: () => {
      clearInterval(sweep);
      offs.forEach((off) => off());
      return io.close();
    },
  };
}
