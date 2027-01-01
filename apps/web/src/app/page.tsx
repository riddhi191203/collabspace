import Link from "next/link";
import { DemoBoard } from "@/components/demo-board";
import { Logo } from "@/components/logo";

const Avatar = ({ c, n }: { c: string; n: string }) => (
  <span
    className="flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
    style={{ background: c }}
  >
    {n}
  </span>
);
const Caption = () => <p className="mt-2 text-xs text-faint">Interface preview with sample data</p>;

function Story({
  id,
  title,
  text,
  children,
  flip,
}: {
  id?: string;
  title: string;
  text: string;
  children: React.ReactNode;
  flip?: boolean;
}) {
  return (
    <section id={id} className="grid scroll-mt-16 items-center gap-8 border-t border-line py-16 lg:grid-cols-12">
      <div className={`lg:col-span-4 ${flip ? "lg:order-2 lg:col-start-9" : ""}`}>
        <h2 className="font-display text-3xl leading-tight font-bold tracking-tight">{title}</h2>
        <p className="mt-3 text-[15px] leading-relaxed text-muted">{text}</p>
      </div>
      <div className={`min-w-0 lg:col-span-7 ${flip ? "lg:col-start-1 lg:row-start-1" : "lg:col-start-6"}`}>
        {children}
      </div>
    </section>
  );
}

const FAQ = [
  [
    "Does it cost anything?",
    "No. The software is built entirely on open-source libraries and runs on your own computer or on free hosting tiers, which have limits on storage, traffic and idle time.",
  ],
  [
    "Can I run it myself?",
    "Yes. It needs Node.js and PostgreSQL. A Docker Compose file and a no-Docker path are both included.",
  ],
  [
    "What works offline?",
    "Reading recently opened projects and tasks, drafting tasks, and editing titles, descriptions, status, priority and dates. Everything else needs a connection.",
  ],
  [
    "Does it use AI?",
    "No. Automations are rules you define, and every number in analytics is calculated from your own task history.",
  ],
  ["Is there video calling?", "No. CollabSpace covers planning, documents and text messaging."],
];

export default function Landing() {
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-line bg-bg/95 backdrop-blur-sm">
        <nav className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-5" aria-label="Main">
          <Link href="/" aria-label="CollabSpace home">
            <Logo />
          </Link>
          <div className="hidden gap-5 text-[13px] text-muted lg:flex">
            <a href="#product" className="hover:text-ink">
              Product
            </a>
            <a href="#features" className="hover:text-ink">
              Features
            </a>
            <a href="#solutions" className="hover:text-ink">
              Solutions
            </a>
            <a href="#security" className="hover:text-ink">
              Security
            </a>
            <Link href="/documentation" className="hover:text-ink">
              Documentation
            </Link>
          </div>
          <span className="flex-1" />
          <Link href="/login" className="btn btn-ghost">
            Log in
          </Link>
          <Link href="/register" className="btn btn-primary">
            Get started
          </Link>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-5">
        <section id="product" className="grid items-center gap-10 py-14 lg:grid-cols-[1fr_1.15fr] lg:py-20">
          <div>
            <h1 className="font-display text-5xl leading-[1.02] font-extrabold tracking-[-0.035em] sm:text-7xl">
              Plan. Collaborate. Deliver.
            </h1>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-muted">
              A project workspace where boards, timelines, documents and conversation stay in step, and you can see your
              team working in them.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/register" className="btn btn-primary btn-lg">
                Create your workspace
              </Link>
              <a href="#features" className="btn btn-lg">
                See how it works
              </a>
            </div>
          </div>
          <DemoBoard />
        </section>

        <div id="features">
          <Story
            title="Plan once, look at it five ways"
            text="Board, list, calendar, timeline and dependency graph are views of the same tasks. Change a date in one and the others already know."
          >
            <div className="panel overflow-x-auto p-4" aria-label="Timeline preview with dependencies" role="img">
              <svg viewBox="0 0 560 170" className="w-full min-w-[420px]" fontSize="11" fill="var(--ink)">
                {["Mon 4", "Mon 11", "Mon 18", "Mon 25"].map((d, i) => (
                  <g key={d}>
                    <line x1={140 + i * 105} y1="18" x2={140 + i * 105} y2="165" stroke="var(--line)" />
                    <text x={144 + i * 105} y="12" fill="var(--faint)">
                      {d}
                    </text>
                  </g>
                ))}
                {[
                  ["API contract", 140, 90, "#b4232f"],
                  ["Sync service", 240, 130, "#b4232f"],
                  ["Settings screen", 250, 70, "var(--accent)"],
                  ["Release", 390, 80, "#b4232f"],
                ].map(([name, x, w, c], i) => (
                  <g key={name as string}>
                    <text x="0" y={45 + i * 34}>
                      {name}
                    </text>
                    <rect x={x as number} y={34 + i * 34} width={w as number} height="14" rx="4" fill={c as string} />
                  </g>
                ))}
                <path
                  d="M230 41h8v34h2M370 75h8v68h12M230 41h8v68h12M320 109h60v34h10"
                  fill="none"
                  stroke="var(--line-strong)"
                  strokeWidth="1.5"
                />
              </svg>
            </div>
            <p className="mt-2 text-xs text-muted">
              Red bars are the critical path: slip one and the estimated finish moves.
            </p>
          </Story>

          <Story
            flip
            title="Write in the same document, at the same time"
            text="Specs and meeting notes sit next to the work. Edits merge without locking anyone out, and offline changes join when you reconnect."
          >
            <div className="panel p-6 text-[15px] leading-7">
              <p className="font-display text-xl font-bold">Release checklist</p>
              <p className="mt-2">
                Freeze the schema on Tuesday
                <span className="relative mx-px border-l-2" style={{ borderColor: "#c2410c" }}>
                  <span
                    className="absolute -top-4 left-0 rounded px-1 text-[10px] font-semibold text-white"
                    style={{ background: "#c2410c" }}
                  >
                    Priya
                  </span>
                </span>{" "}
                and run the migration on staging first.
              </p>
              <p className="mt-3">
                Support needs the <span className="bg-[#0f766e]/20">new error messages</span>
                <span className="relative border-l-2" style={{ borderColor: "#0f766e" }}>
                  <span
                    className="absolute -top-4 left-0 rounded px-1 text-[10px] font-semibold text-white"
                    style={{ background: "#0f766e" }}
                  >
                    Jonas
                  </span>
                </span>{" "}
                before Friday.
              </p>
              <p className="mt-3">☑ Back up production &nbsp; ☐ Announce the window</p>
            </div>
            <Caption />
          </Story>

          <Story
            title="Talk where the work is"
            text="Channels, direct messages and threads, with mentions that reach only people allowed to read them."
          >
            <div className="panel divide-y divide-line">
              <p className="px-4 py-2 text-[13px] font-semibold"># release</p>
              {[
                ["#c2410c", "P", "Priya", "Staging migration finished in 41 seconds."],
                ["#0f766e", "J", "Jonas", "Nice. I will move the runbook task to review."],
                ["#a8326e", "M", "Mei", "@Priya can you pin the rollback steps?"],
              ].map(([c, n, name, text]) => (
                <div key={name} className="flex gap-3 px-4 py-3">
                  <Avatar c={c!} n={n!} />
                  <div>
                    <p className="text-xs font-semibold">{name}</p>
                    <p className="text-[13px]">{text}</p>
                  </div>
                </div>
              ))}
            </div>
            <Caption />
          </Story>

          <Story
            flip
            title="Let rules do the chasing"
            text="Choose a trigger, add conditions, pick actions. Preview which tasks a rule would match before you switch it on. No code runs except the actions listed."
          >
            <ol className="space-y-2">
              {[
                ["When", "a task is created", "var(--accent)"],
                ["Only if", "priority is urgent", "var(--warn)"],
                ["Then", "assign the on-call person", "var(--ok)"],
                ["Then", "create a subtask “Write the incident note”", "var(--ok)"],
              ].map(([k, v, c], i) => (
                <li key={i} className="panel flex gap-3 p-3" style={{ marginLeft: i * 20 }}>
                  <b className="w-16 shrink-0 text-[13px]" style={{ color: c }}>
                    {k}
                  </b>
                  <span>{v}</span>
                </li>
              ))}
            </ol>
          </Story>

          <Story
            title="Numbers that come from what happened"
            text="Cycle time, cumulative flow, burndown and velocity are calculated from task history. An empty workspace shows empty charts."
          >
            <div className="panel p-4" role="img" aria-label="Sample burndown chart">
              <svg viewBox="0 0 500 160" className="w-full">
                {[20, 60, 100, 140].map((y) => (
                  <line key={y} x1="0" x2="500" y1={y} y2={y} stroke="var(--line)" />
                ))}
                <path d="M10 20L490 140" stroke="var(--faint)" strokeDasharray="5 5" fill="none" />
                <path
                  d="M10 20H80L130 44H200L250 78H300L350 84L400 118"
                  stroke="var(--accent)"
                  strokeWidth="2.5"
                  fill="none"
                />
                <circle cx="400" cy="118" r="4" fill="var(--accent)" />
              </svg>
            </div>
            <Caption />
          </Story>
        </div>

        <section id="solutions" className="scroll-mt-16 border-t border-line py-16">
          <h2 className="font-display text-3xl font-bold tracking-tight">From request to release</h2>
          <ol className="mt-6 grid gap-6 md:grid-cols-4">
            {[
              ["Capture", "Add work from a board, the command palette, or a GitHub reference."],
              ["Shape", "Set owners, dates and blockers. Pull it into a sprint with a capacity."],
              ["Build", "Move cards, comment and write the spec together, live."],
              ["Review", "See what shipped, what carried over and how long it took."],
            ].map(([t, d], i) => (
              <li key={t} className="border-t-2 border-ink pt-3">
                <p className="font-semibold">
                  {i + 1}. {t}
                </p>
                <p className="mt-1 text-muted">{d}</p>
              </li>
            ))}
          </ol>
          <div className="mt-10 overflow-x-auto">
            <table className="w-full text-left max-sm:text-xs">
              <caption className="mb-2 text-left font-semibold">
                Compared with stitching separate tools together
              </caption>
              <thead className="border-b border-line-strong text-xs text-muted">
                <tr>
                  <th className="py-2 font-medium">You need</th>
                  <th className="font-medium">Separate tools</th>
                  <th className="font-medium">CollabSpace</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["A task discussed in chat", "Copy a link between apps", "Comment and message beside the task"],
                  ["A spec for a project", "A second permission system", "Same project access as the tasks"],
                  ["Status of a blocked item", "Ask around", "Marked blocked from its dependencies"],
                  ["Knowing who changed a date", "Depends on the tool", "Task history with restore"],
                ].map((r) => (
                  <tr key={r[0]} className="border-b border-line">
                    {r.map((c, i) => (
                      <td key={i} className={`py-2.5 pr-4 ${i === 0 ? "font-medium" : i === 1 ? "text-muted" : ""}`}>
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section id="security" className="scroll-mt-16 border-t border-line py-16">
          <h2 className="font-display text-3xl font-bold tracking-tight">Built to keep workspaces apart</h2>
          <dl className="mt-6 grid gap-x-10 gap-y-5 md:grid-cols-2">
            {[
              [
                "Checked on the server",
                "Every request, socket room, document session, download and search result is checked against your membership.",
              ],
              [
                "Passwords and sessions",
                "Argon2id hashing, HTTP-only cookies, CSRF tokens, rate limits and one-time links.",
              ],
              ["No silent overwrites", "Saving over someone else’s change shows both versions and asks you."],
              [
                "Sharing is opt-in",
                "Public roadmaps are off by default, show only the fields you pick and can be revoked at once.",
              ],
            ].map(([t, d]) => (
              <div key={t}>
                <dt className="font-semibold">{t}</dt>
                <dd className="text-muted">{d}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-6 max-w-2xl text-xs text-faint">
            Uploaded files are type-checked but not scanned for malware. No software is perfectly secure.
          </p>
        </section>

        <section className="border-t border-line py-16">
          <h2 className="font-display text-3xl font-bold tracking-tight">Open-source underneath</h2>
          <p className="mt-2 max-w-2xl text-muted">
            Next.js, Express, PostgreSQL, Prisma, Socket.IO, Yjs with Hocuspocus, and Tiptap. No paid service is
            required to run it.
          </p>
          <h2 className="mt-12 font-display text-3xl font-bold tracking-tight">Questions</h2>
          <div className="mt-4 max-w-2xl">
            {FAQ.map(([q, a]) => (
              <details key={q} className="border-b border-line py-3">
                <summary className="cursor-pointer font-medium">{q}</summary>
                <p className="mt-2 text-muted">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="my-10 rounded-xl bg-ink px-6 py-12 text-bg sm:px-12">
          <h2 className="max-w-lg font-display text-4xl leading-tight font-bold tracking-tight">
            Put the next project somewhere everyone can see it move.
          </h2>
          <Link href="/register" className="btn btn-primary btn-lg mt-6">
            Create your workspace
          </Link>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-5 py-8 text-[13px] text-muted">
          <Logo size={18} />
          <span className="flex-1">A portfolio software project.</span>
          <Link href="/documentation">Documentation</Link>
          <a href="#security">Security</a>
          <Link href="/privacy">Privacy</Link>
          <Link href="/login">Log in</Link>
        </div>
      </footer>
    </>
  );
}
