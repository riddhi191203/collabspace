import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import {
  app,
  db,
  join,
  makeProject,
  makeTask,
  makeWorkspace,
  outbox,
  PASSWORD,
  resetDatabase,
  signUp,
  tokenFromMail,
  type Client,
} from "./helpers";

let owner: Client, admin: Client, member: Client, guest: Client, outsider: Client;
let ws: string, otherWs: string;
let open: Awaited<ReturnType<typeof makeProject>>,
  secret: Awaited<ReturnType<typeof makeProject>>,
  foreign: Awaited<ReturnType<typeof makeProject>>;
let openTask: { id: string; version: number },
  secretTask: { id: string; version: number },
  foreignTask: { id: string; version: number };

beforeAll(async () => {
  await resetDatabase();
  [owner, admin, member, guest, outsider] = [
    await signUp("Olive"),
    await signUp("Adam"),
    await signUp("Mina"),
    await signUp("Gus"),
    await signUp("Xavi"),
  ];
  ws = await makeWorkspace(owner);
  open = await makeProject(owner, ws, "OPEN");
  secret = await makeProject(owner, ws, "SEC", { isPrivate: true });
  await join(owner, ws, admin, "ADMIN");
  await join(owner, ws, member, "MEMBER");
  await join(owner, ws, guest, "GUEST", [open.id]);
  otherWs = await makeWorkspace(outsider, "Rival");
  foreign = await makeProject(outsider, otherWs, "RIV");
  openTask = await makeTask(owner, ws, open.id, "Public roadmap item");
  secretTask = await makeTask(owner, ws, secret.id, "Zanzibar acquisition plan");
  foreignTask = await makeTask(outsider, otherWs, foreign.id, "Rival secret sauce");
});

describe("authentication", () => {
  it("does not reveal whether an email is registered", async () => {
    const taken = await request(app)
      .post("/api/v1/auth/register")
      .send({ name: "Z", email: owner.email, password: PASSWORD });
    const fresh = await request(app)
      .post("/api/v1/auth/register")
      .send({ name: "Z", email: "new@example.test", password: PASSWORD });
    expect([taken.status, taken.body]).toEqual([fresh.status, fresh.body]);
    const known = await request(app).post("/api/v1/auth/forgot-password").send({ email: owner.email });
    const unknown = await request(app).post("/api/v1/auth/forgot-password").send({ email: "nobody@example.test" });
    expect(known.body).toEqual(unknown.body);
    const wrong = await request(app).post("/api/v1/auth/login").send({ email: owner.email, password: "nope" });
    const missing = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "nobody@example.test", password: "nope" });
    expect(wrong.body.error.message).toBe(missing.body.error.message);
  });

  it("requires a verified email and stores only hashes", async () => {
    const creds = { email: "new@example.test", password: PASSWORD };
    const res = await request(app).post("/api/v1/auth/login").send(creds);
    expect(res.body.error.code).toBe("EMAIL_NOT_VERIFIED");
    const token = tokenFromMail(creds.email);
    expect(await db.authToken.findFirst({ where: { tokenHash: token } })).toBeNull();
    const user = await db.user.findUniqueOrThrow({ where: { email: creds.email } });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it("uses HttpOnly cookies and single-use reset tokens that end other sessions", async () => {
    const victim = await signUp("Victor");
    await request(app).post("/api/v1/auth/forgot-password").send({ email: victim.email }).expect(200);
    const token = tokenFromMail(victim.email);
    await request(app).post("/api/v1/auth/reset-password").send({ token, password: "Brand-new-pass-1" }).expect(200);
    await request(app).post("/api/v1/auth/reset-password").send({ token, password: "Brand-new-pass-2" }).expect(400);
    await victim.get("/auth/me").expect(401);
    const login = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: victim.email, password: "Brand-new-pass-1" })
      .expect(200);
    expect(String(login.headers["set-cookie"])).toMatch(/HttpOnly.*SameSite=Lax/);
  });

  it("rejects writes without a CSRF token or from another origin", async () => {
    await owner.agent.post(`/api/v1/w/${ws}/projects`).send({ name: "x", key: "XX" }).expect(403);
    await owner.post("/workspaces", { name: "x" }).set("origin", "https://evil.example").expect(403);
  });

  it("rejects unknown fields (mass assignment)", async () => {
    await owner.patch(`/w/${ws}/tasks/${openTask.id}`, { version: openTask.version, workspaceId: otherWs }).expect(400);
  });
});

describe("tenant isolation", () => {
  it("hides another workspace completely", async () => {
    await outsider.get(`/w/${ws}`).expect(404);
    await outsider.get(`/w/${ws}/tasks`).expect(404);
    await outsider.get(`/w/${ws}/members`).expect(404);
    await outsider.post(`/w/${ws}/projects`, { name: "x", key: "XX" }).expect(404);
  });

  it("rejects foreign ids even inside your own workspace", async () => {
    await outsider.get(`/w/${otherWs}/tasks/${openTask.id}`).expect(404);
    await outsider.get(`/w/${otherWs}/projects/${open.id}`).expect(404);
    await outsider.patch(`/w/${otherWs}/tasks/${openTask.id}`, { version: 1, title: "pwned" }).expect(404);
    await outsider.post(`/w/${otherWs}/projects/${open.id}/tasks`, { title: "pwned" }).expect(404);
    await outsider.del(`/w/${otherWs}/tasks/${openTask.id}`).expect(404);
    // References smuggled through a body are validated too.
    await outsider
      .post(`/w/${otherWs}/tasks/${foreignTask.id}/dependencies`, { targetId: openTask.id, type: "BLOCKS" })
      .expect(404);
    await outsider
      .post(`/w/${otherWs}/projects/${foreign.id}/tasks`, { title: "x", statusId: open.statuses[0]!.id })
      .expect(400);
    await outsider
      .post(`/w/${otherWs}/projects/${foreign.id}/tasks`, { title: "x", assigneeIds: [owner.id] })
      .expect(400);
  });

  it("keeps search inside the tenant", async () => {
    const mine = await owner.get(`/w/${ws}/search?q=secret`).expect(200);
    expect(JSON.stringify(mine.body)).not.toContain("sauce");
    const theirs = await outsider.get(`/w/${otherWs}/search?q=zanzibar`).expect(200);
    expect(theirs.body.data).toEqual([]);
  });

  it("enforces the tenant boundary in the database itself", async () => {
    await expect(
      db.taskDependency.create({
        data: { workspaceId: ws, fromId: openTask.id, toId: foreignTask.id, type: "BLOCKS" },
      }),
    ).rejects.toThrow();
  });
});

describe("roles", () => {
  it("hides private projects from members and unshared projects from guests", async () => {
    await member.get(`/w/${ws}/projects/${secret.id}`).expect(404);
    await member.get(`/w/${ws}/tasks/${secretTask.id}`).expect(404);
    await admin.get(`/w/${ws}/projects/${secret.id}`).expect(200);
    const list = await member.get(`/w/${ws}/tasks`).expect(200);
    expect(list.body.data.map((t: { id: string }) => t.id)).not.toContain(secretTask.id);
    const found = await member.get(`/w/${ws}/search?q=zanzibar`).expect(200);
    expect(found.body.data).toEqual([]);
    const guestProjects = await guest.get(`/w/${ws}/projects`).expect(200);
    expect(guestProjects.body.data.map((p: { id: string }) => p.id)).toEqual([open.id]);
  });

  it("applies the permission matrix", async () => {
    const project = (key: string) => ({ name: "n", key });
    await member.post(`/w/${ws}/projects`, project("MEM")).expect(201);
    await guest.post(`/w/${ws}/projects`, project("GST")).expect(403);
    await guest.post(`/w/${ws}/documents`, {}).expect(403);
    await member.post(`/w/${ws}/invitations`, { email: "q@example.test", role: "MEMBER" }).expect(403);
    await member.patch(`/w/${ws}/settings`, { name: "Mine now" }).expect(403);
    await admin.patch(`/w/${ws}/settings`, { name: "Acme" }).expect(200);
    await admin.del(`/w/${ws}/settings`, { confirm: "Acme" }).expect(403);
    await member.get(`/w/${ws}/automations`).expect(403);
    // Guests comment on shared projects but cannot edit tasks.
    await guest.post(`/w/${ws}/tasks/${openTask.id}/comments`, { body: "Looks good" }).expect(201);
    await guest.patch(`/w/${ws}/tasks/${openTask.id}`, { version: 99, title: "x" }).expect(403);
    await guest.get(`/w/${ws}/analytics`).expect(403);
  });

  it("prevents privilege escalation", async () => {
    await admin.patch(`/w/${ws}/members/${owner.id}`, { role: "MEMBER" }).expect(403);
    await admin.patch(`/w/${ws}/members/${member.id}`, { role: "ADMIN" }).expect(403);
    await admin.patch(`/w/${ws}/members/${admin.id}`, { role: "MEMBER" }).expect(403);
    await member.patch(`/w/${ws}/members/${member.id}`, { role: "ADMIN" }).expect(403);
    await owner.patch(`/w/${ws}/members/${member.id}`, { role: "OWNER" }).expect(400);
    await admin.del(`/w/${ws}/members/${owner.id}`).expect(409);
    await admin.post(`/w/${ws}/transfer`, { userId: admin.id, password: PASSWORD }).expect(403);
  });

  it("revokes access immediately on removal", async () => {
    const temp = await signUp("Temp");
    await join(owner, ws, temp, "MEMBER");
    await temp.get(`/w/${ws}/tasks/${openTask.id}`).expect(200);
    await owner.del(`/w/${ws}/members/${temp.id}`).expect(200);
    await temp.get(`/w/${ws}/tasks/${openTask.id}`).expect(404);
  });

  it("only lets the invited address accept, once", async () => {
    const invite = await owner
      .post(`/w/${ws}/invitations`, { email: "someone@example.test", role: "MEMBER" })
      .expect(201);
    const token = new URL(invite.body.data.url).searchParams.get("token");
    await outsider.post("/invitations/accept", { token }).expect(403);
    expect(outbox.some((m) => m.to === "someone@example.test")).toBe(true);
    await owner.del(`/w/${ws}/invitations/${invite.body.data.id}`).expect(200);
    await outsider.post("/invitations/accept", { token }).expect(404);
  });

  it("stops demo accounts from damaging the shared demo workspace", async () => {
    const demo = await signUp("Demoowner");
    const id = await makeWorkspace(demo, "Demo space");
    await db.user.update({ where: { id: demo.id }, data: { isDemo: true } });
    await demo.post(`/w/${id}/settings/archive`).expect(403);
    await demo.del(`/w/${id}/settings`, { confirm: "Demo space" }).expect(403);
    await demo.post(`/w/${id}/invitations`, { email: "x@example.test", role: "MEMBER" }).expect(403);
    await demo.del(`/w/${id}/members/${demo.id}`).expect(403);
    await demo.del("/auth/account", { password: PASSWORD }).expect(403);
  });

  it("limits password guessing per account without locking out others on the same address", async () => {
    process.env.TEST_RATE_LIMIT = "1";
    try {
      const attempt = (email: string) =>
        request(app).post("/api/v1/auth/login").send({ email, password: "wrong-password-1" });
      for (let i = 0; i < 10; i++) await attempt("target@example.test").expect(401);
      await attempt("target@example.test").expect(429);
      await attempt("someone-else@example.test").expect(401);
    } finally {
      delete process.env.TEST_RATE_LIMIT;
    }
  });
});
