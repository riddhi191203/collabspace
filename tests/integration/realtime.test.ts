import { HocuspocusProvider, HocuspocusProviderWebsocket } from "@hocuspocus/provider";
import type { DomainEvent } from "@collabspace/shared";
import { createServer } from "node:http";
import { io, type Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import * as Y from "yjs";
import { attachCollaboration } from "../../apps/api/src/realtime/collab";
import { attachSocket } from "../../apps/api/src/realtime/socket";
import {
  app,
  db,
  drain,
  join,
  listen,
  makeProject,
  makeTask,
  makeWorkspace,
  resetDatabase,
  signUp,
  type Client,
} from "./helpers";

let owner: Client, mate: Client, outsider: Client, ws: string, otherWs: string;
let project: Awaited<ReturnType<typeof makeProject>>, secret: Awaited<ReturnType<typeof makeProject>>;
let url: string;
let socketServer: ReturnType<typeof attachSocket>, collab: ReturnType<typeof attachCollaboration>;
const cleanup: (() => void)[] = [];

beforeAll(async () => {
  await resetDatabase();
  const server = createServer(app);
  socketServer = attachSocket(server);
  collab = attachCollaboration(server);
  ({ url } = await listen(server));
  [owner, mate, outsider] = [await signUp("Olive"), await signUp("Mina"), await signUp("Xavi")];
  ws = await makeWorkspace(owner);
  project = await makeProject(owner, ws);
  secret = await makeProject(owner, ws, "SEC", { isPrivate: true });
  await join(owner, ws, mate, "MEMBER");
  otherWs = await makeWorkspace(outsider, "Rival");
});

afterAll(async () => {
  cleanup.forEach((fn) => fn());
  await collab.close();
  await socketServer.close();
});

const ticket = async (c: Client) => (await c.get("/auth/ticket").expect(200)).body.data.ticket as string;
const until = async (check: () => boolean | Promise<boolean>, ms = 8000) => {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
};

async function connect(client: Client, workspaceId: string, since: number | null = null) {
  const socket: Socket = io(url, {
    auth: { ticket: await ticket(client) },
    transports: ["websocket"],
    reconnection: false,
  });
  cleanup.push(() => socket.disconnect());
  const events: DomainEvent[] = [];
  socket.on("event", (e) => events.push(e));
  await new Promise<void>((resolve, reject) => {
    socket.on("connect", () => resolve());
    socket.on("connect_error", reject);
  });
  const ack = await socket.emitWithAck("subscribe", { workspaceId, since });
  return { socket, events, ack: ack as { ok: boolean; cursor: number; resync: boolean } };
}

describe("socket events", () => {
  it("rejects bad tickets and foreign workspaces", async () => {
    const bad = io(url, { auth: { ticket: "nope" }, transports: ["websocket"], reconnection: false });
    cleanup.push(() => bad.disconnect());
    await new Promise<void>((resolve) => bad.on("connect_error", () => resolve()));
    const intruder = await connect(outsider, ws);
    expect(intruder.ack.ok).toBe(false);
  });

  it("delivers live updates only to people who may see them", async () => {
    const watcher = await connect(mate, ws);
    const intruder = await connect(outsider, otherWs);
    const task = await makeTask(owner, ws, project.id, "Live");
    await makeTask(owner, ws, secret.id, "Hidden");
    await drain();
    await until(() => watcher.events.some((e) => e.entityId === task.id));
    expect(watcher.events.every((e) => e.projectId !== secret.id)).toBe(true);
    expect(intruder.events).toEqual([]);
  });

  it("tells a reconnecting client it missed events", async () => {
    const first = await connect(mate, ws);
    first.socket.disconnect();
    await makeTask(owner, ws, project.id, "While away");
    await drain();
    const back = await connect(mate, ws, first.ack.cursor);
    expect(back.ack.resync).toBe(true);
    expect((await connect(mate, ws, back.ack.cursor)).ack.resync).toBe(false);
  });
});

describe("collaborative documents", () => {
  async function open(client: Client, name: string) {
    const doc = new Y.Doc();
    const socket = new HocuspocusProviderWebsocket({
      url: `${url.replace("http", "ws")}/collab`,
      WebSocketPolyfill: WebSocket,
      maxAttempts: 1,
    });
    const state = { synced: false, failed: false, closed: 0 };
    const provider = new HocuspocusProvider({
      websocketProvider: socket,
      name,
      document: doc,
      token: await ticket(client),
      onSynced: () => (state.synced = true),
      onAuthenticationFailed: () => (state.failed = true),
      onClose: ({ event }) => (state.closed = event.code),
    });
    provider.attach();
    cleanup.push(() => (provider.destroy(), socket.destroy()));
    return { doc, provider, state };
  }

  it("merges simultaneous edits, persists them and revokes removed users", async () => {
    const id = (await owner.post(`/w/${ws}/documents`, { title: "Spec" }).expect(201)).body.data.id;
    const a = await open(owner, id);
    const b = await open(mate, id);
    await until(() => a.state.synced && b.state.synced);
    a.doc.getText("notes").insert(0, "from olive ");
    b.doc.getText("notes").insert(0, "from mina ");
    const paragraph = new Y.XmlElement("paragraph");
    paragraph.insert(0, [new Y.XmlText("Searchable kumquat")]);
    a.doc.getXmlFragment("default").insert(0, [paragraph]);
    await until(
      () =>
        a.doc.getText("notes").toString() === b.doc.getText("notes").toString() && b.doc.getText("notes").length > 15,
    );

    await until(async () => (await db.document.findUniqueOrThrow({ where: { id } })).text.includes("kumquat"), 12_000);
    const found = await mate.get(`/w/${ws}/search?q=kumquat`).expect(200);
    expect(found.body.data[0].type).toBe("document");

    const intruder = await open(outsider, id);
    await until(() => intruder.state.failed);
    expect(intruder.doc.getText("notes").length).toBe(0);

    await owner.del(`/w/${ws}/members/${mate.id}`).expect(200);
    await until(
      () =>
        b.state.closed === 4403 ||
        !collab.hocuspocus.documents
          .get(id)
          ?.getConnections()
          .some((c) => c.context.userId === mate.id),
    );
    a.doc.getText("notes").insert(0, "after removal ");
    await new Promise((r) => setTimeout(r, 400));
    expect(b.doc.getText("notes").toString()).not.toContain("after removal");
  });
});
