import Link from "next/link";
import { Logo } from "@/components/logo";

export const metadata = { title: "Documentation" };

const SECTIONS: [string, [string, string][]][] = [
  [
    "Getting started",
    [
      [
        "Workspaces",
        "A workspace is a private space for one team. You can belong to several and switch from the sidebar.",
      ],
      [
        "Projects and tasks",
        "A project has its own columns, members, milestones and sprints. Tasks get IDs such as ENG-12.",
      ],
    ],
  ],
  [
    "Roles",
    [
      ["Owner", "Everything, including transfer and deletion."],
      ["Admin", "Manages projects, members, automations, integrations and workspace settings."],
      ["Member", "Works in workspace-visible projects and any private project they are added to."],
      ["Guest", "Sees only what is explicitly shared with them."],
    ],
  ],
  [
    "Working together",
    [
      ["Live updates", "Changes appear without reloading. The indicator at the top shows whether you are connected."],
      ["Conflicts", "If someone saves before you, you are shown both versions and choose what to apply."],
      ["Offline", "Recently opened projects stay readable. Task drafts and simple edits are queued and sent later."],
    ],
  ],
  [
    "Keyboard",
    [
      ["Ctrl K or ⌘K", "Search and commands."],
      ["Space on a card", "Pick it up, move with arrow keys, press Space to drop."],
      ["Ctrl Enter", "Post a comment."],
    ],
  ],
];

export default function Documentation() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-8">
      <Link href="/" aria-label="CollabSpace home">
        <Logo />
      </Link>
      <h1 className="mt-8 font-display text-4xl font-bold tracking-tight">Using CollabSpace</h1>
      {SECTIONS.map(([title, items]) => (
        <section key={title} className="mt-8 border-t border-line pt-5">
          <h2 className="text-lg font-semibold">{title}</h2>
          <dl className="mt-3 space-y-3">
            {items.map(([t, d]) => (
              <div key={t}>
                <dt className="font-medium">{t}</dt>
                <dd className="text-muted">{d}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </main>
  );
}
