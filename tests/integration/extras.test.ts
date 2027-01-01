import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../../apps/api/src/lib/env";
import { drain, app, db, join, makeProject, makeTask, makeWorkspace, resetDatabase, signUp } from "./helpers";

// Nothing leaves the machine: only the call that would reach the push service is replaced.
const send = vi.hoisted(() => vi.fn());
vi.mock("../../apps/api/node_modules/web-push", async (original) => {
  const real = (await original<{ default: object }>()).default;
  return { default: { ...real, sendNotification: send }, WebPushError: class extends Error {} };
});

beforeEach(resetDatabase);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  env.GOOGLE_CLIENT_ID = env.GOOGLE_CLIENT_SECRET = undefined;
  env.VAPID_PUBLIC_KEY = env.VAPID_PRIVATE_KEY = undefined;
});

async function setUp() {
  const owner = await signUp("Olive");
  const ws = await makeWorkspace(owner);
  const project = await makeProject(owner, ws);
  return { owner, ws, project, base: `/w/${ws}/projects/${project.id}` };
}

describe("Google sign-in and connected accounts", () => {
  const googleSays = (email_verified: boolean) =>
    vi.stubGlobal("fetch", async (url: string) =>
      new URL(url).host === "oauth2.googleapis.com"
        ? Response.json({ access_token: "g-token" })
        : Response.json({ sub: "g-1", email: "Gwen@example.test", email_verified, name: "Gwen" }),
    );
  async function signIn() {
    const agent = request.agent(app);
    const start = await agent.get("/api/v1/auth/google").expect(302);
    const url = new URL(start.headers.location!);
    const end = await agent
      .get("/api/v1/auth/google/callback")
      .query({ code: "c", state: url.searchParams.get("state") })
      .expect(302);
    return { agent, url, location: end.headers.location! };
  }
  const configure = () => {
    env.GOOGLE_CLIENT_ID = "id";
    env.GOOGLE_CLIENT_SECRET = "secret";
  };

  it("signs in with a verified address, lists the connection and can disconnect it", async () => {
    configure();
    googleSays(true);
    const { agent, url, location } = await signIn();
    expect(url.host).toBe("accounts.google.com");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(location).toBe(`${env.APP_URL}/app`);
    const me = (await agent.get("/api/v1/auth/me").expect(200)).body.data;
    expect(me.user.email).toBe("gwen@example.test");
    expect((await agent.get("/api/v1/auth/identities")).body.data).toMatchObject([{ provider: "google" }]);
    await agent.delete("/api/v1/auth/identities/google").expect(403); // no CSRF token
    await agent.delete("/api/v1/auth/identities/google").set("x-csrf-token", me.csrfToken).expect(200);
    await agent.delete("/api/v1/auth/identities/google").set("x-csrf-token", me.csrfToken).expect(404);
  });

  it("refuses an unverified address and stays hidden without keys", async () => {
    await request(app).get("/api/v1/auth/google").expect(404);
    configure();
    googleSays(false);
    expect((await signIn()).location).toBe(`${env.APP_URL}/login?error=google_email`);
    expect(await db.user.count()).toBe(0);
  });
});

describe("custom fields", () => {
  it("validates values, keeps them in history, and removes them with the field", async () => {
    const { owner, ws, project, base } = await setUp();
    await owner.post(`${base}/fields`, { name: "Severity", type: "SELECT" }).expect(400);
    await owner.post(`${base}/fields`, { name: "Severity", type: "SELECT", options: ["Low", "High"] }).expect(201);
    await owner.post(`${base}/fields`, { name: "severity", type: "TEXT" }).expect(409);
    await owner.post(`${base}/fields`, { name: "Cost", type: "NUMBER" }).expect(201);
    const [severity, cost] = (await owner.get(base)).body.data.fields;
    const task = await makeTask(owner, ws, project.id, "Leak", { fields: { [severity.id]: "Low" } });
    const url = `/w/${ws}/tasks/${task.id}`;

    await owner.patch(url, { version: 1, fields: { [severity.id]: "Huge" } }).expect(400);
    await owner.patch(url, { version: 1, fields: { [cost.id]: "12" } }).expect(400);
    await owner.patch(url, { version: 1, fields: { unknownfield1: "x" } }).expect(400);
    const changed = await owner.patch(url, { version: 1, fields: { [cost.id]: 12 } }).expect(200);
    expect(changed.body.data.fields).toEqual({ [severity.id]: "Low", [cost.id]: 12 });

    await owner.post(`${url}/versions/1/restore`).expect(200);
    expect((await owner.get(url)).body.data.fields).toEqual({ [severity.id]: "Low" });

    await owner.del(`${base}/fields/${severity.id}`).expect(200);
    expect((await owner.get(url)).body.data.fields).toEqual({});
  });
});

describe("saved templates", () => {
  it("recreates columns, fields and tasks in a new project, within one workspace", async () => {
    const { owner, ws, project, base } = await setUp();
    await owner.post(`${base}/fields`, { name: "Client", type: "TEXT" }).expect(201);
    const [field] = (await owner.get(base)).body.data.fields;
    await makeTask(owner, ws, project.id, "Kick off", {
      statusId: project.statuses[1]!.id,
      dueDate: "2027-02-01",
      fields: { [field.id]: "Acme" },
    });
    await owner.post(`${base}/template`, { name: "Onboarding", includeTasks: true }).expect(201);
    await owner.post(`${base}/template`, { name: "Onboarding" }).expect(409);
    const [template] = (await owner.get(`/w/${ws}/templates`)).body.data;
    expect(template).toMatchObject({ name: "Onboarding", columns: 3, fields: 1, tasks: 1, canDelete: true });

    const made = await makeProject(owner, ws, "NEW", { templateId: template.id });
    const detail = (await owner.get(`/w/${ws}/projects/${made.id}`)).body.data;
    const [task] = (await owner.get(`/w/${ws}/tasks?projectId=${made.id}`)).body.data;
    expect(task).toMatchObject({ key: "NEW-1", title: "Kick off", dueDate: null, statusId: made.statuses[1]!.id });
    expect(task.fields).toEqual({ [detail.fields[0].id]: "Acme" });

    const outsider = await signUp("Otto");
    const other = await makeWorkspace(outsider, "Other");
    await outsider.post(`/w/${other}/projects`, { name: "Steal", key: "STL", templateId: template.id }).expect(404);
    await outsider.del(`/w/${other}/templates/${template.id}`).expect(404);
    await owner.del(`/w/${ws}/templates/${template.id}`).expect(200);
  });
});

describe("project files", () => {
  it("lists files attached to the project, hides them from outsiders and deletes them with it", async () => {
    const { owner, ws, project, base } = await setUp();
    await owner.agent
      .post(`/api/v1/w/${ws}/files?projectId=${project.id}`)
      .set("x-csrf-token", owner.csrf)
      .attach("file", Buffer.from("brief"), "brief.txt")
      .expect(201);
    expect((await owner.get(`${base}/files`)).body.data).toMatchObject([{ name: "brief.txt", size: 5 }]);

    const guest = await signUp("Gus");
    await join(owner, ws, guest, "GUEST");
    await guest.get(`${base}/files`).expect(404);

    await owner.del(base, { confirm: "Project ENG" }).expect(200);
    expect(await db.attachment.count()).toBe(0);
  });
});

describe("browser push", () => {
  const subscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    keys: { p256dh: "p".repeat(80), auth: "a".repeat(22) },
  };

  it("accepts only push services, delivers notifications and stops after sign-out", async () => {
    env.VAPID_PUBLIC_KEY = "public-key";
    env.VAPID_PRIVATE_KEY = "private-key";
    send.mockResolvedValue({ statusCode: 201 });
    const { owner, ws, project } = await setUp();
    const mia = await signUp("Mia");
    await join(owner, ws, mia, "MEMBER");

    for (const endpoint of [
      "https://internal.test/x",
      "http://fcm.googleapis.com/x",
      "https://evilfcm.googleapis.com.test/x",
    ])
      await mia.post("/auth/push", { ...subscription, endpoint }).expect(400);
    await mia.post("/auth/push", subscription).expect(201);
    expect((await mia.get("/auth/push")).body.data.endpoints).toEqual([subscription.endpoint]);

    await makeTask(owner, ws, project.id, "For Mia", { assigneeIds: [mia.id] });
    await drain();
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0]![1] as string).title).toContain("For Mia");

    await mia.post("/auth/logout").expect(200);
    expect(await db.pushSubscription.count()).toBe(0);
  });
});
