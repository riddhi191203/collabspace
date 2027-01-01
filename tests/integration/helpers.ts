import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { createApp } from "../../apps/api/src/app";
import { db } from "../../apps/api/src/lib/core";
import { flushOutbox } from "../../apps/api/src/lib/events";
import { runJobs } from "../../apps/api/src/lib/jobs";
import { outbox } from "../../apps/api/src/lib/mailer";
import "../../apps/api/src/modules/automations";

export { db, outbox, flushOutbox, runJobs };
export const app = createApp();

export async function resetDatabase() {
  const tables = await db.$queryRaw<
    { tablename: string }[]
  >`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
  outbox.length = 0;
}

/** Runs queued work to completion, as the background worker would. */
export async function drain() {
  while (await runJobs()) await flushOutbox();
  await flushOutbox();
}

export const tokenFromMail = (to: string) => {
  const mail = [...outbox].reverse().find((m) => m.to === to && m.text.includes("token="));
  if (!mail) throw new Error(`no token email for ${to}`);
  return /token=([\w-]+)/.exec(mail.text)![1]!;
};

export type Client = Awaited<ReturnType<typeof signUp>>;
export const PASSWORD = "Correct-horse-9";

export async function signUp(name: string) {
  const email = `${name.toLowerCase()}@example.test`;
  const agent = request.agent(app);
  await agent.post("/api/v1/auth/register").send({ name, email, password: PASSWORD }).expect(201);
  await agent
    .post("/api/v1/auth/verify-email")
    .send({ token: tokenFromMail(email) })
    .expect(200);
  const login = await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD }).expect(200);
  const csrf: string = login.body.data.csrfToken;
  const me = await agent.get("/api/v1/auth/me").expect(200);
  const send = (method: "post" | "patch" | "put" | "delete") => (url: string, body?: object) =>
    agent[method](`/api/v1${url}`)
      .set("x-csrf-token", csrf)
      .send(body ?? {});
  return {
    name,
    email,
    id: me.body.data.user.id as string,
    agent,
    csrf,
    cookie: login.headers["set-cookie"]![0]!.split(";")[0]!,
    get: (url: string) => agent.get(`/api/v1${url}`),
    post: send("post"),
    patch: send("patch"),
    put: send("put"),
    del: send("delete"),
  };
}

export async function makeWorkspace(owner: Client, name = "Acme") {
  const res = await owner.post("/workspaces", { name }).expect(201);
  return res.body.data.id as string;
}

export async function join(
  owner: Client,
  workspaceId: string,
  user: Client,
  role: "ADMIN" | "MEMBER" | "GUEST",
  projectIds: string[] = [],
) {
  const invite = await owner.post(`/w/${workspaceId}/invitations`, { email: user.email, role, projectIds }).expect(201);
  const token = new URL(invite.body.data.url).searchParams.get("token");
  await user.post("/invitations/accept", { token }).expect(200);
}

export async function makeProject(client: Client, workspaceId: string, key = "ENG", extra: object = {}) {
  const res = await client.post(`/w/${workspaceId}/projects`, { name: `Project ${key}`, key, ...extra }).expect(201);
  const id = res.body.data.id as string;
  const detail = await client.get(`/w/${workspaceId}/projects/${id}`).expect(200);
  return { id, statuses: detail.body.data.statuses as { id: string; name: string; category: string }[] };
}

export async function makeTask(
  client: Client,
  workspaceId: string,
  projectId: string,
  title: string,
  extra: object = {},
) {
  const res = await client.post(`/w/${workspaceId}/projects/${projectId}/tasks`, { title, ...extra }).expect(201);
  return res.body.data as { id: string; key: string; version: number; statusId: string; position: number };
}

export async function listen(server: Server = createServer(app)) {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return { server, url: `http://localhost:${(server.address() as AddressInfo).port}` };
}
