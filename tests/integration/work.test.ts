import { createHmac } from "node:crypto";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import {
  app,
  db,
  drain,
  join,
  makeProject,
  makeTask,
  makeWorkspace,
  resetDatabase,
  signUp,
  type Client,
} from "./helpers";
import { runSchedule } from "../../apps/api/src/modules/scheduler";

let owner: Client, mate: Client, ws: string;
let project: Awaited<ReturnType<typeof makeProject>>;
const status = (category: string) => project.statuses.find((s) => s.category === category)!.id;
const task = (id: string) => owner.get(`/w/${ws}/tasks/${id}`).then((r) => r.body.data);

beforeAll(async () => {
  await resetDatabase();
  [owner, mate] = [await signUp("Olive"), await signUp("Mina")];
  ws = await makeWorkspace(owner);
  project = await makeProject(owner, ws);
  await join(owner, ws, mate, "MEMBER");
});

describe("tasks", () => {
  it("numbers tasks uniquely under concurrency", async () => {
    const made = await Promise.all(
      Array.from({ length: 10 }, (_, i) => makeTask(owner, ws, project.id, `Parallel ${i}`)),
    );
    expect(new Set(made.map((t) => t.key)).size).toBe(10);
  });

  it("lets exactly one of two simultaneous edits win", async () => {
    const t = await makeTask(owner, ws, project.id, "Contested");
    const results = await Promise.all([
      owner.patch(`/w/${ws}/tasks/${t.id}`, { version: t.version, title: "Olive's title" }),
      mate.patch(`/w/${ws}/tasks/${t.id}`, { version: t.version, title: "Mina's title" }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const loser = results.find((r) => r.status === 409)!;
    expect(loser.body.error.code).toBe("VERSION_CONFLICT");
    expect(loser.body.error.details.current.version).toBe(t.version + 1);
    expect(loser.body.error.details.current.title).toBe((await task(t.id)).title);
  });

  it("keeps history and restores as a new revision", async () => {
    const t = await makeTask(owner, ws, project.id, "Original");
    await owner.patch(`/w/${ws}/tasks/${t.id}`, { version: 1, title: "Renamed", priority: "HIGH" }).expect(200);
    await owner.post(`/w/${ws}/tasks/${t.id}/versions/1/restore`).expect(200);
    const after = await task(t.id);
    expect([after.title, after.priority, after.version]).toEqual(["Original", "NONE", 3]);
    expect(after.versions).toHaveLength(3);
  });

  it("keeps a stable order when two people move cards at once", async () => {
    const column = status("IN_PROGRESS");
    const a = await makeTask(owner, ws, project.id, "A", { statusId: column });
    const b = await makeTask(owner, ws, project.id, "B", { statusId: column });
    const [c, d] = [await makeTask(owner, ws, project.id, "C"), await makeTask(owner, ws, project.id, "D")];
    await Promise.all([
      owner.post(`/w/${ws}/tasks/${c.id}/move`, { statusId: column, beforeId: b.id, version: c.version }).expect(200),
      mate.post(`/w/${ws}/tasks/${d.id}/move`, { statusId: column, beforeId: b.id, version: d.version }).expect(200),
    ]);
    const rows = await db.task.findMany({ where: { statusId: column }, orderBy: { position: "asc" } });
    expect(new Set(rows.map((r) => r.position)).size).toBe(rows.length);
    expect(rows[0]!.id).toBe(a.id);
    expect(rows.at(-1)!.id).toBe(b.id);
  });

  it("soft deletes and restores", async () => {
    const t = await makeTask(owner, ws, project.id, "Disposable");
    await owner.del(`/w/${ws}/tasks/${t.id}`).expect(200);
    await owner.get(`/w/${ws}/tasks/${t.id}`).expect(404);
    await owner.post(`/w/${ws}/tasks/${t.id}/restore`).expect(200);
    await owner.get(`/w/${ws}/tasks/${t.id}`).expect(200);
  });

  it("does not create duplicates when a request is retried", async () => {
    const send = () =>
      owner
        .post(`/w/${ws}/projects/${project.id}/tasks`, { title: "Offline draft" })
        .set("idempotency-key", "draft-123");
    const first = await send().expect(201);
    const retry = await send().expect(201);
    expect(retry.body.data.id).toBe(first.body.data.id);
    expect(await db.task.count({ where: { title: "Offline draft" } })).toBe(1);
  });

  it("creates the next occurrence of a recurring task once", async () => {
    const t = await makeTask(owner, ws, project.id, "Weekly report", { dueDate: "2027-01-04" });
    await owner.patch(`/w/${ws}/tasks/${t.id}`, { version: 1, recurrence: { every: 1, unit: "week" } }).expect(200);
    await owner.patch(`/w/${ws}/tasks/${t.id}`, { version: 2, statusId: status("DONE") }).expect(200);
    await owner.patch(`/w/${ws}/tasks/${t.id}`, { version: 3, statusId: status("TODO") }).expect(200);
    await owner.patch(`/w/${ws}/tasks/${t.id}`, { version: 4, statusId: status("DONE") }).expect(200);
    const all = await db.task.findMany({ where: { title: "Weekly report" }, orderBy: { number: "asc" } });
    expect(all).toHaveLength(2);
    expect(all[1]!.dueDate!.toISOString().slice(0, 10)).toBe("2027-01-11");
  });
});

describe("dependencies", () => {
  const link = (from: string, to: string, type = "BLOCKS") =>
    owner.post(`/w/${ws}/tasks/${from}/dependencies`, { targetId: to, type });

  it("rejects self references and cycles, and reports blocked tasks", async () => {
    const [a, b, c] = await Promise.all(["a", "b", "c"].map((n) => makeTask(owner, ws, project.id, `dep ${n}`)));
    await link(a!.id, a!.id).expect(400);
    await link(a!.id, b!.id).expect(201);
    await link(b!.id, c!.id).expect(201);
    const cycle = await link(c!.id, a!.id).expect(409);
    expect(cycle.body.error.code).toBe("DEPENDENCY_CYCLE");
    await link(a!.id, c!.id, "BLOCKED_BY").expect(409);
    expect((await task(b!.id)).blocked).toBe(true);
    const schedule = await owner.get(`/w/${ws}/projects/${project.id}/schedule`).expect(200);
    expect(schedule.body.data.critical).toEqual(expect.arrayContaining([a!.id, b!.id, c!.id]));
  });

  it("cannot be raced into a cycle", async () => {
    for (let i = 0; i < 5; i++) {
      const [x, y] = [await makeTask(owner, ws, project.id, `x${i}`), await makeTask(owner, ws, project.id, `y${i}`)];
      const results = await Promise.all([link(x.id, y.id), link(y.id, x.id)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    }
  });
});

describe("background work", () => {
  it("delivers one notification per event, respecting preferences", async () => {
    const t = await makeTask(owner, ws, project.id, "Notify me", { assigneeIds: [mate.id] });
    await drain();
    let inbox = (await mate.get(`/w/${ws}/notifications`)).body.data;
    expect(inbox.items.filter((n: { link: string }) => n.link.includes(t.id))).toHaveLength(1);
    await mate
      .put(`/w/${ws}/preferences`, {
        assignment: true,
        mention: true,
        comment: false,
        status: true,
        deadline: true,
        email: false,
      })
      .expect(200);
    await owner.post(`/w/${ws}/tasks/${t.id}/comments`, { body: "quiet" }).expect(201);
    await drain();
    inbox = (await mate.get(`/w/${ws}/notifications`)).body.data;
    expect(inbox.items.some((n: { kind: string }) => n.kind === "comment")).toBe(false);
  });

  it("sends deadline reminders once", async () => {
    const t = await makeTask(owner, ws, project.id, "Due soon", { assigneeIds: [mate.id], dueDate: "2030-06-01" });
    await runSchedule(new Date("2030-06-01T08:00:00Z"));
    await runSchedule(new Date("2030-06-01T09:00:00Z"));
    await drain();
    expect(
      await db.notification.count({ where: { userId: mate.id, kind: "deadline", link: { contains: t.id } } }),
    ).toBe(1);
  });

  it("runs automation rules and stops recursion", async () => {
    const rule = await owner
      .post(`/w/${ws}/automations`, {
        name: "Urgent triage",
        trigger: "task.created",
        conditions: [{ field: "priority", op: "is", value: "URGENT" }],
        actions: [
          { type: "assign", userId: mate.id },
          { type: "create_subtask", title: "Write postmortem" },
        ],
      })
      .expect(201);
    // A rule that feeds itself: every follow-up is also urgent-eligible.
    await owner
      .post(`/w/${ws}/automations`, {
        name: "Runaway",
        trigger: "task.created",
        actions: [{ type: "create_followup", title: "again" }],
      })
      .expect(201);
    const t = await makeTask(owner, ws, project.id, "Outage", { priority: "URGENT" });
    await drain();
    const after = await task(t.id);
    expect(after.assigneeIds).toContain(mate.id);
    expect(after.subtasks.map((s: { title: string }) => s.title)).toContain("Write postmortem");
    expect(await db.task.count({ where: { title: "again" } })).toBeLessThanOrEqual(6);
    const rules = (await owner.get(`/w/${ws}/automations`)).body.data;
    expect(rules.find((r: { id: string }) => r.id === rule.body.data.id).executions[0].status).toBe("SUCCESS");
  });

  it("carries unfinished work over and records velocity from real tasks", async () => {
    const base = `/w/${ws}/projects/${project.id}/sprints`;
    const one = (await owner.post(base, { name: "S1", startDate: "2027-01-04", endDate: "2027-01-15" }).expect(201))
      .body.data.id;
    const two = (await owner.post(base, { name: "S2", startDate: "2027-01-18", endDate: "2027-01-29" }).expect(201))
      .body.data.id;
    const a = await makeTask(owner, ws, project.id, "sprint done", { sprintId: one, storyPoints: 5 });
    const b = await makeTask(owner, ws, project.id, "sprint open", { sprintId: one, storyPoints: 3 });
    await owner.post(`${base}/${one}/start`).expect(200);
    await owner.post(`${base}/${two}/start`).expect(409);
    await owner.patch(`/w/${ws}/tasks/${a.id}`, { version: a.version, statusId: status("DONE") }).expect(200);
    await owner.post(`${base}/${one}/complete`, { carryOverTo: two }).expect(200);
    expect((await task(b.id)).sprintId).toBe(two);
    const report = (await owner.get(`${base}/${one}/report`).expect(200)).body.data;
    expect(report.velocity).toEqual([{ name: "S1", points: 5 }]);
  });
});

describe("files, sharing and webhooks", () => {
  it("validates uploads and authorizes downloads", async () => {
    const t = await makeTask(owner, ws, project.id, "With file");
    const url = `/api/v1/w/${ws}/files?taskId=${t.id}`;
    const upload = (name: string, data: Buffer) =>
      owner.agent.post(url).set("x-csrf-token", owner.csrf).attach("file", data, name);
    await upload("evil.html", Buffer.from("<script>")).expect(400);
    await upload("fake.png", Buffer.from("not an image")).expect(400);
    const ok = await upload("../../notes.txt", Buffer.from("hello")).expect(201);
    expect(ok.body.data.name).not.toContain("/");
    const file = await owner.get(`/w/${ws}/files/${ok.body.data.id}`).expect(200);
    expect(file.headers["content-disposition"]).toContain("attachment");
    await request(app).get(`/api/v1/w/${ws}/files/${ok.body.data.id}`).expect(401);
    const stranger = await signUp("Stranger");
    await stranger.get(`/w/${ws}/files/${ok.body.data.id}`).expect(404);
  });

  it("shares only the selected fields and revokes instantly", async () => {
    await makeTask(owner, ws, project.id, "Roadmap thing", {
      description: "internal detail",
      priority: "HIGH",
      dueDate: "2027-02-01",
    });
    const base = `/w/${ws}/projects/${project.id}/shares`;
    const url: string = (await owner.post(base, { fields: ["status"] }).expect(201)).body.data.url;
    const token = url.split("/").pop()!;
    const page = await request(app).get(`/api/v1/public/roadmap/${token}`).expect(200);
    const text = JSON.stringify(page.body);
    expect(text).toContain("Roadmap thing");
    for (const hidden of ["internal detail", "HIGH", "2027-02-01", owner.email]) expect(text).not.toContain(hidden);
    const id = (await owner.get(base)).body.data[0].id;
    await owner.del(`${base}/${id}`).expect(200);
    await request(app).get(`/api/v1/public/roadmap/${token}`).expect(404);
  });

  it("verifies webhook signatures, ignores replays and closes merged work", async () => {
    const t = await makeTask(owner, ws, project.id, "Ship it");
    const hook = (
      await owner
        .post(`/w/${ws}/integrations`, { repo: "acme/app", projectId: project.id, closeOnMerge: true })
        .expect(201)
    ).body.data;
    const payload = JSON.stringify({
      repository: { full_name: "acme/app" },
      pull_request: {
        title: `${t.key} ship`,
        html_url: "https://github.com/acme/app/pull/1",
        number: 1,
        state: "closed",
        merged: true,
        head: { ref: "x" },
      },
    });
    const deliver = (secret: string, delivery: string) =>
      request(app)
        .post(hook.webhookPath)
        .set("content-type", "application/json")
        .set("x-github-delivery", delivery)
        .set("x-hub-signature-256", `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`)
        .send(payload);
    await deliver("wrong", "d1").expect(401);
    expect((await deliver(hook.secret, "d1").expect(200)).body.data).toEqual({ linked: 1 });
    expect((await deliver(hook.secret, "d1").expect(200)).body.data).toEqual({ duplicate: true });
    const after = await task(t.id);
    expect(after.category).toBe("DONE");
    expect(after.links[0].state).toBe("merged");
  });
});
