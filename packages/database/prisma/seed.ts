/**
 * Creates (or recreates) the fictional demo workspace. Safe to rerun: it only touches
 * data belonging to the @demo.collabspace.local accounts.
 */
import argon2 from "argon2";
import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import * as Y from "yjs";
import { createDb, type Priority, type StatusCategory } from "../src/index";

config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)), quiet: true });
if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_SEED !== "true") {
  console.error("Set ALLOW_DEMO_SEED=true to create demo accounts in production.");
  process.exit(1);
}
const db = createDb(process.env.DATABASE_URL!);
const PASSWORD = process.env.DEMO_PASSWORD ?? "Demo-Workspace-1";
const DOMAIN = "@demo.collabspace.local";

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
const date = (offset: number) =>
  new Date(`${new Date(Date.now() + offset * DAY).toISOString().slice(0, 10)}T00:00:00Z`);

async function wipe() {
  const users = await db.user.findMany({ where: { email: { endsWith: DOMAIN } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const owned = await db.membership.findMany({
    where: { userId: { in: ids }, role: "OWNER" },
    select: { workspaceId: true },
  });
  for (const { workspaceId } of owned) {
    await db.task.deleteMany({ where: { workspaceId } });
    await db.comment.deleteMany({ where: { workspaceId } });
    await db.activityEvent.deleteMany({ where: { workspaceId } });
    await db.notification.deleteMany({ where: { workspaceId } });
    await db.attachment.deleteMany({ where: { workspaceId } });
    await db.workspace.delete({ where: { id: workspaceId } });
  }
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

function docState(blocks: [tag: string, text: string][]) {
  const doc = new Y.Doc();
  const nodes = blocks.map(([tag, text]) => {
    const el = new Y.XmlElement(tag.startsWith("h") ? "heading" : "paragraph");
    if (tag.startsWith("h")) el.setAttribute("level", Number(tag[1]) as never);
    el.insert(0, [new Y.XmlText(text)]);
    return el;
  });
  doc.getXmlFragment("default").insert(0, nodes);
  return { state: new Uint8Array(Y.encodeStateAsUpdate(doc)), text: blocks.map(([, t]) => t).join("\n") };
}

async function main() {
  await wipe();
  const passwordHash = await argon2.hash(PASSWORD, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
  const people = [
    ["priya", "Priya Raman", "OWNER"],
    ["jonas", "Jonas Weber", "ADMIN"],
    ["mei", "Mei Tanaka", "MEMBER"],
    ["diego", "Diego Alvarez", "MEMBER"],
    ["sam", "Sam Okafor", "GUEST"],
  ] as const;
  const user: Record<string, string> = {};
  for (const [handle, name] of people) {
    const u = await db.user.create({
      data: { name, email: handle + DOMAIN, passwordHash, isDemo: true, emailVerifiedAt: new Date() },
    });
    user[handle] = u.id;
  }
  const ws = await db.workspace.create({
    data: {
      name: "Northwind Studio (demo)",
      slug: `northwind-demo-${Date.now()}`,
      accent: "#0f766e",
      members: {
        create: people.map(([handle, , role]) => ({
          userId: user[handle]!,
          role,
          weeklyCapacityHours: handle === "mei" ? 24 : null,
        })),
      },
    },
  });
  const labels: Record<string, string> = {};
  for (const [name, color] of [
    ["bug", "#b4232f"],
    ["design", "#a8326e"],
    ["backend", "#2745d6"],
    ["content", "#8f5b0a"],
  ] as const)
    labels[name] = (await db.label.create({ data: { workspaceId: ws.id, name, color } })).id;

  async function project(
    key: string,
    name: string,
    color: string,
    description: string,
    extra: { isPrivate?: boolean; state?: "ACTIVE" | "PLANNED" | "PAUSED" } = {},
  ) {
    const columns: [string, StatusCategory, string][] = [
      ["Backlog", "BACKLOG", "#8b8f98"],
      ["To do", "TODO", "#64748b"],
      ["In progress", "IN_PROGRESS", "#d97706"],
      ["In review", "IN_PROGRESS", "#0e7490"],
      ["Done", "DONE", "#15803d"],
    ];
    const p = await db.project.create({
      data: {
        workspaceId: ws.id,
        key,
        name,
        color,
        description,
        ownerId: user.priya,
        startDate: date(-45),
        targetDate: date(30),
        ...extra,
        members: {
          create: [
            ["priya", "LEAD"],
            ["jonas", "EDITOR"],
            ["mei", "EDITOR"],
            ["diego", "EDITOR"],
          ].map(([h, role]) => ({ userId: user[h!]!, role: role as "LEAD" })),
        },
        statuses: { create: columns.map(([n, category, c], position) => ({ name: n, category, color: c, position })) },
      },
      include: { statuses: { orderBy: { position: "asc" } } },
    });
    return { id: p.id, status: (n: string) => p.statuses.find((s) => s.name === n)! };
  }

  const web = await project(
    "WEB",
    "Website relaunch",
    "#2745d6",
    "New marketing site and sign-up flow, shipping before the spring campaign.",
  );
  const app = await project("APP", "Mobile app 2.0", "#a8326e", "Offline-first rebuild of the field app.");
  await project("OPS", "Office move", "#8f5b0a", "Leases, movers and network setup.", { state: "PLANNED" });
  await project("HIR", "Hiring plan", "#0e6a8a", "Private planning for the next two roles.", { isPrivate: true });
  await db.projectMember.create({ data: { projectId: web.id, userId: user.sam!, role: "COMMENTER" } });
  await db.projectFavorite.create({ data: { projectId: web.id, userId: user.priya! } });

  const launch = await db.milestone.create({ data: { projectId: web.id, name: "Public launch", dueDate: date(18) } });
  const freeze = await db.milestone.create({ data: { projectId: web.id, name: "Content freeze", dueDate: date(8) } });

  const s1Start = -30,
    s2Start = -16,
    s3Start = -2;
  const sprint = (name: string, goal: string, start: number, closed: boolean, started: boolean) =>
    db.sprint.create({
      data: {
        projectId: web.id,
        name,
        goal,
        startDate: date(start),
        endDate: date(start + 13),
        capacityPoints: 30,
        startedAt: started ? date(start) : null,
        completedAt: closed ? date(start + 13) : null,
      },
    });
  const s1 = await sprint("Sprint 1", "Agree the structure and visual direction", s1Start, true, true);
  const s2 = await sprint("Sprint 2", "Build the core pages", s2Start, true, true);
  const s3 = await sprint("Sprint 3", "Sign-up flow ready for real traffic", s3Start, false, true);

  let counter: Record<string, number> = {};
  let order = 0;
  interface T {
    title: string;
    column: string;
    who?: string[];
    priority?: Priority;
    points?: number;
    hours?: number;
    start?: number;
    due?: number;
    created?: number;
    started?: number;
    done?: number;
    sprint?: string;
    milestone?: string;
    label?: string;
    description?: string;
  }
  async function task(p: typeof web, t: T) {
    const status = p.status(t.column);
    counter = { ...counter, [p.id]: (counter[p.id] ?? 0) + 1 };
    const row = await db.task.create({
      data: {
        workspaceId: ws.id,
        projectId: p.id,
        number: counter[p.id]!,
        title: t.title,
        description: t.description ?? "",
        statusId: status.id,
        priority: t.priority ?? "NONE",
        position: ++order * 1024,
        creatorId: user.priya,
        storyPoints: t.points,
        estimateHours: t.hours,
        startDate: t.start === undefined ? null : date(t.start),
        dueDate: t.due === undefined ? null : date(t.due),
        createdAt: ago(t.created ?? 20),
        startedAt: t.started === undefined ? null : ago(t.started),
        completedAt: t.done === undefined ? null : ago(t.done),
        sprintId: t.sprint,
        sprintAddedAt: t.sprint ? ago(t.created ?? 20) : null,
        milestoneId: t.milestone,
        assignees: { create: (t.who ?? []).map((h) => ({ userId: user[h]! })) },
        followers: { create: (t.who ?? []).map((h) => ({ userId: user[h]! })) },
        labels: t.label ? { create: { labelId: labels[t.label]! } } : undefined,
      },
    });
    await db.activityEvent.create({
      data: {
        workspaceId: ws.id,
        projectId: p.id,
        taskId: row.id,
        actorId: user[t.who?.[0] ?? "priya"],
        verb: t.done !== undefined ? "task.completed" : "task.created",
        detail: { title: t.title },
        createdAt: ago(t.done ?? t.created ?? 20),
      },
    });
    return row;
  }

  // Finished sprints: history that the analytics and velocity charts are calculated from.
  const history: [string, string, number, number, string, number, number, number][] = [
    ["Audit the current site", "mei", 3, 8, s1.id, 32, 29, 26],
    ["Interview five customers", "priya", 5, 14, s1.id, 32, 28, 22],
    ["Sitemap and page outlines", "diego", 3, 10, s1.id, 31, 26, 20],
    ["Visual direction: two options", "mei", 8, 20, s1.id, 31, 25, 18],
    ["Set up the repository and previews", "jonas", 2, 6, s1.id, 30, 29, 27],
    ["Component library basics", "diego", 5, 16, s2.id, 18, 15, 10],
    ["Home page build", "mei", 8, 24, s2.id, 18, 14, 6],
    ["Pricing page build", "diego", 5, 14, s2.id, 17, 11, 5],
    ["Contact form and spam protection", "jonas", 3, 8, s2.id, 16, 10, 4],
    ["Content model for the blog", "priya", 2, 5, s2.id, 16, 9, 3],
  ];
  for (const [title, who, points, hours, sprintId, created, started, done] of history) {
    const row = await task(web, {
      title,
      column: "Done",
      who: [who],
      points,
      hours,
      sprint: sprintId,
      created,
      started,
      done,
      priority: points > 4 ? "HIGH" : "MEDIUM",
    });
    await db.timeEntry.create({
      data: {
        taskId: row.id,
        userId: user[who]!,
        minutes: Math.round(hours * 60 * (0.8 + (points % 3) * 0.2)),
        date: date(-done),
      },
    });
  }
  for (const s of [s1, s2]) {
    const tasks = await db.task.findMany({ where: { sprintId: s.id } });
    const snapshot = tasks.map((t) => ({
      points: t.storyPoints ?? 0,
      addedOn: t.sprintAddedAt!.toISOString().slice(0, 10),
      completedOn: t.completedAt!.toISOString().slice(0, 10),
    }));
    await db.sprint.update({
      where: { id: s.id },
      data: {
        completedPoints: snapshot.reduce((a, t) => a + t.points, 0),
        snapshot: { tasks: snapshot, total: tasks.length, done: tasks.length },
      },
    });
  }

  const api = await task(web, {
    title: "Sign-up API with email verification",
    column: "Done",
    who: ["jonas"],
    priority: "HIGH",
    points: 5,
    hours: 16,
    start: -6,
    due: -1,
    sprint: s3.id,
    created: 9,
    started: 6,
    done: 1,
    label: "backend",
    milestone: launch.id,
  });
  const flow = await task(web, {
    title: "Build the three-step sign-up flow",
    column: "In progress",
    who: ["mei"],
    priority: "URGENT",
    points: 8,
    hours: 24,
    start: -2,
    due: 4,
    sprint: s3.id,
    created: 9,
    started: 2,
    milestone: launch.id,
    description:
      "## Acceptance\n\n- Works on a 390px screen\n- Errors appear next to the field\n- Keyboard only is possible",
  });
  const analytics = await task(web, {
    title: "Instrument the sign-up funnel",
    column: "To do",
    who: ["diego"],
    priority: "HIGH",
    points: 3,
    hours: 8,
    start: 5,
    due: 7,
    sprint: s3.id,
    created: 8,
    label: "backend",
    milestone: launch.id,
  });
  const copy = await task(web, {
    title: "Write onboarding emails",
    column: "In review",
    who: ["priya"],
    priority: "MEDIUM",
    points: 3,
    hours: 6,
    start: -1,
    due: 2,
    sprint: s3.id,
    created: 7,
    started: 3,
    label: "content",
    milestone: freeze.id,
  });
  const load = await task(web, {
    title: "Load test the sign-up endpoint",
    column: "To do",
    who: ["jonas"],
    priority: "MEDIUM",
    points: 2,
    hours: 6,
    start: 8,
    due: 10,
    sprint: s3.id,
    created: 5,
    milestone: launch.id,
    label: "backend",
  });
  const mobile = await task(web, {
    title: "Fix checkout layout on small screens",
    column: "In progress",
    who: ["diego"],
    priority: "HIGH",
    points: 2,
    hours: 5,
    due: -2,
    sprint: s3.id,
    created: 6,
    started: 4,
    label: "bug",
  });
  const release = await task(web, {
    title: "Launch announcement and release",
    column: "Backlog",
    who: ["priya", "mei"],
    priority: "HIGH",
    points: 3,
    hours: 10,
    start: 12,
    due: 18,
    created: 5,
    label: "content",
    milestone: launch.id,
  });
  await task(web, {
    title: "Dark mode for the docs pages",
    column: "Backlog",
    priority: "LOW",
    points: 3,
    created: 4,
    label: "design",
  });
  await task(web, {
    title: "Redirect map from old URLs",
    column: "Backlog",
    who: ["jonas"],
    priority: "MEDIUM",
    points: 2,
    created: 3,
    due: 14,
    hours: 4,
  });
  await task(web, {
    title: "Accessibility pass on forms",
    column: "To do",
    who: ["mei"],
    priority: "HIGH",
    points: 3,
    hours: 8,
    due: 9,
    created: 3,
    label: "design",
    sprint: s3.id,
  });

  for (const [from, to] of [
    [api, flow],
    [flow, analytics],
    [flow, load],
    [analytics, release],
    [load, release],
    [copy, release],
  ] as const)
    await db.taskDependency.create({ data: { workspaceId: ws.id, fromId: from.id, toId: to.id, type: "BLOCKS" } });
  await db.checklistItem.createMany({
    data: ["Email and password step", "Workspace step", "Invite step", "Empty and error states"].map((text, i) => ({
      taskId: flow.id,
      text,
      done: i < 2,
      position: i,
    })),
  });
  await db.comment.createMany({
    data: [
      {
        workspaceId: ws.id,
        taskId: flow.id,
        authorId: user.priya,
        body: "Can we keep the invite step skippable? Several interviewees start alone.",
        createdAt: ago(2),
      },
      {
        workspaceId: ws.id,
        taskId: flow.id,
        authorId: user.mei,
        body: "Yes. Skip is the default action there now.",
        createdAt: ago(1),
      },
      {
        workspaceId: ws.id,
        taskId: mobile.id,
        authorId: user.diego,
        body: "Reproduced at 360px. The summary column overflows.",
        createdAt: ago(1),
      },
    ],
  });

  for (const [title, column, who, priority, due] of [
    ["Offline storage schema", "Done", "jonas", "HIGH", -8],
    ["Sync conflict screen", "In progress", "mei", "HIGH", 3],
    ["Background upload queue", "To do", "diego", "MEDIUM", 11],
    ["Barcode scanner spike", "Backlog", "diego", "LOW", 20],
    ["Crash reporting", "In review", "jonas", "URGENT", 1],
    ["New tab bar icons", "To do", "mei", "LOW", 12],
  ] as const)
    await task(app, {
      title,
      column,
      who: [who],
      priority,
      due,
      hours: 8,
      points: 3,
      created: 15,
      started: column === "Backlog" || column === "To do" ? undefined : 9,
      done: column === "Done" ? 8 : undefined,
    });

  for (const [projectId, count] of Object.entries(counter))
    await db.project.update({ where: { id: projectId }, data: { taskCounter: count } });

  const general = await db.channel.create({ data: { workspaceId: ws.id, name: "general" } });
  const releaseChannel = await db.channel.create({
    data: { workspaceId: ws.id, name: "web-release", projectId: web.id },
  });
  const chat: [string, string, string, number][] = [
    [general.id, "priya", "Welcome to the demo workspace. Everything here is sample data.", 9],
    [general.id, "diego", "Office move dates are in the OPS project.", 3],
    [releaseChannel.id, "jonas", "Sign-up API is merged and on staging.", 1.1],
    [releaseChannel.id, "mei", "Great. Wiring the first step to it this afternoon.", 1],
    [releaseChannel.id, "priya", "Content freeze is next week. Please get copy into review by Thursday.", 0.4],
  ];
  for (const [channelId, who, body, days] of chat)
    await db.message.create({
      data: {
        channelId,
        authorId: user[who],
        body,
        clientId: crypto.randomUUID(),
        createdAt: ago(days),
        pinned: body.startsWith("Content freeze"),
      },
    });
  await db.channelMember.createMany({
    data: Object.values(user).map((userId) => ({ channelId: general.id, userId, lastReadAt: ago(2) })),
  });

  await db.document.create({
    data: {
      workspaceId: ws.id,
      projectId: web.id,
      title: "Launch plan",
      createdById: user.priya,
      ...docState([
        ["h2", "Goal"],
        ["p", "Ship the new site and sign-up flow before the spring campaign."],
        ["h2", "Rollout"],
        ["p", "Deploy behind a flag, invite twenty existing customers, then open to everyone."],
        ["h2", "Rollback"],
        ["p", "Point the domain back to the old site. No data migration is involved."],
      ]),
    },
  });
  await db.document.create({
    data: {
      workspaceId: ws.id,
      title: "Team handbook",
      createdById: user.jonas,
      ...docState([
        ["h2", "How we work"],
        ["p", "Two-week sprints. Anything blocked for more than a day gets a comment saying why."],
      ]),
    },
  });

  await db.automationRule.create({
    data: {
      workspaceId: ws.id,
      name: "Urgent work gets the lead",
      trigger: "task.created",
      createdById: user.priya!,
      conditions: [{ field: "priority", op: "is", value: "URGENT" }],
      actions: [
        { type: "assign", userId: user.jonas! },
        { type: "comment", body: "Flagged urgent: Jonas added to triage." },
      ],
    },
  });
  await db.notification.createMany({
    data: [
      {
        workspaceId: ws.id,
        userId: user.priya!,
        kind: "comment",
        title: 'Mei Tanaka commented on "Build the three-step sign-up flow"',
        link: `/w/${ws.id}/p/${web.id}?task=${flow.id}`,
        dedupeKey: "seed-1",
      },
      {
        workspaceId: ws.id,
        userId: user.priya!,
        kind: "deadline",
        title: '"Write onboarding emails" is due soon',
        link: `/w/${ws.id}/p/${web.id}?task=${copy.id}`,
        dedupeKey: "seed-2",
      },
    ],
  });

  console.log(
    `Demo workspace ready.\nSign in as priya${DOMAIN} (owner), mei${DOMAIN} (member) or sam${DOMAIN} (guest)\nPassword: ${PASSWORD}`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
