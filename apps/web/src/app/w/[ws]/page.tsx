"use client";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ago, describeActivity, shortDate, today } from "@/lib/format";
import { useMe, useMemberMap, useProjects, useWorkspace, useWsId, useWsQuery } from "@/lib/queries";
import type { Activity, Notice } from "@/lib/types";
import { Avatar, Dot, ErrorState, Page, PriorityIcon, Skeleton } from "@/components/ui";
import type { Priority } from "@collabspace/shared";

interface Brief {
  id: string;
  key: string;
  title: string;
  projectId: string;
  projectName: string;
  color: string;
  priority: Priority;
  dueDate: string | null;
}
interface Home {
  assigned: Brief[];
  blocked: Brief[];
  sprints: {
    id: string;
    name: string;
    projectId: string;
    projectName: string;
    endDate: string;
    total: number;
    done: number;
  }[];
  activity: Activity[];
}

export default function HomePage() {
  const ws = useWsId();
  const me = useMe();
  const home = useWsQuery<Home>(["home"], "/home", { offline: true });
  const projects = useProjects();
  const inbox = useWsQuery<{ unread: number; items: Notice[] }>(["notifications"], "/notifications");
  const members = useMemberMap();
  const role = useWorkspace().data?.role;
  if (home.isPending) return <Skeleton rows={9} />;
  if (!home.data) return <ErrorState error={home.error} retry={() => void home.refetch()} />;
  const { assigned, blocked, sprints, activity } = home.data;
  const now = today();
  const groups = [
    ["Overdue", assigned.filter((t) => t.dueDate && t.dueDate < now)],
    ["Due today", assigned.filter((t) => t.dueDate === now)],
    ["Coming up", assigned.filter((t) => t.dueDate && t.dueDate > now).slice(0, 8)],
    ["No date", assigned.filter((t) => !t.dueDate).slice(0, 6)],
  ] as const;
  const attention = groups[0][1].length + groups[1][1].length;

  const row = (t: Brief) => (
    <Link
      key={t.id}
      href={`/w/${ws}/p/${t.projectId}?task=${t.id}`}
      className="row min-h-10 border-b border-line px-3 py-2 last:border-0 hover:bg-sunken"
    >
      <PriorityIcon priority={t.priority} />
      <span className="key w-16 shrink-0">{t.key}</span>
      <span className="min-w-0 flex-1 truncate font-medium">{t.title}</span>
      <span className="row text-xs text-muted max-sm:hidden">
        <Dot color={t.color} className="size-2!" />
        {t.projectName}
      </span>
      <span
        className={`w-14 text-right text-xs ${t.dueDate && t.dueDate < now ? "font-semibold text-danger" : "text-muted"}`}
      >
        {t.dueDate && shortDate(t.dueDate)}
      </span>
    </Link>
  );

  return (
    <Page
      title="Home"
      actions={
        <>
          <Link className="btn" href={`/w/${ws}/projects?new=1`}>
            New project
          </Link>
          <Link className="btn btn-primary" href={`/w/${ws}/my-tasks?new=1`}>
            <Plus size={14} /> New task
          </Link>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-x-10 gap-y-8 p-4 sm:p-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight">
              {attention
                ? `${attention} thing${attention > 1 ? "s" : ""} need${attention > 1 ? "" : "s"} you today, ${me.data?.user.name.split(" ")[0]}.`
                : `Nothing is due today, ${me.data?.user.name.split(" ")[0]}.`}
            </h2>
            {blocked.length > 0 && (
              <p className="text-danger">
                {blocked.length} of your tasks {blocked.length > 1 ? "are" : "is"} blocked.
              </p>
            )}
          </div>
          {assigned.length === 0 && (
            <p className="text-muted">No open tasks are assigned to you. Pick something up from a project board.</p>
          )}
          {groups.map(
            ([label, list]) =>
              list.length > 0 && (
                <section key={label} aria-label={label}>
                  <h3 className={`mb-1 text-[13px] font-semibold ${label === "Overdue" ? "text-danger" : ""}`}>
                    {label}
                  </h3>
                  <div className="overflow-hidden rounded-lg border border-line bg-surface">{list.map(row)}</div>
                </section>
              ),
          )}
          {blocked.length > 0 && (
            <section>
              <h3 className="mb-1 text-[13px] font-semibold">Blocked</h3>
              <div className="overflow-hidden rounded-lg border border-line bg-surface">{blocked.map(row)}</div>
            </section>
          )}
        </div>
        <div className="space-y-7">
          {sprints.length > 0 && (
            <section>
              <h3 className="mb-2 text-[13px] font-semibold">Active sprints</h3>
              {sprints.map((s) => (
                <Link key={s.id} href={`/w/${ws}/p/${s.projectId}?view=sprints`} className="mb-3 block">
                  <div className="row justify-between">
                    <span className="font-medium">
                      {s.name} · {s.projectName}
                    </span>
                    <span className="text-xs text-muted">ends {shortDate(s.endDate)}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-sunken">
                    <div className="h-full bg-accent" style={{ width: `${s.total ? (s.done / s.total) * 100 : 0}%` }} />
                  </div>
                  <span className="key">
                    {s.done}/{s.total} tasks done
                  </span>
                </Link>
              ))}
            </section>
          )}
          <section>
            <h3 className="mb-2 text-[13px] font-semibold">Projects</h3>
            {(projects.data ?? [])
              .filter((p) => !p.archived)
              .slice(0, 6)
              .map((p) => (
                <Link key={p.id} href={`/w/${ws}/p/${p.id}`} className="row py-1.5 hover:underline">
                  <Dot color={p.color} />
                  <span className="flex-1 truncate">{p.name}</span>
                  <span className="h-1 w-20 overflow-hidden rounded-full bg-sunken">
                    <span
                      className="block h-full"
                      style={{ width: `${p.taskCount ? (p.doneCount / p.taskCount) * 100 : 0}%`, background: p.color }}
                    />
                  </span>
                  <span className="key w-10 text-right">
                    {p.doneCount}/{p.taskCount}
                  </span>
                </Link>
              ))}
            {projects.data?.length === 0 && (
              <Link className="text-accent" href={`/w/${ws}/projects?new=1`}>
                Create your first project
              </Link>
            )}
          </section>
          {(inbox.data?.unread ?? 0) > 0 && (
            <section>
              <h3 className="mb-2 text-[13px] font-semibold">Unread</h3>
              {inbox
                .data!.items.filter((n) => !n.readAt)
                .slice(0, 4)
                .map((n) => (
                  <Link key={n.id} href={n.link} className="block py-1 hover:underline">
                    {n.title} <span className="text-xs text-faint">{ago(n.createdAt)}</span>
                  </Link>
                ))}
            </section>
          )}
          {activity.length > 0 && (
            <section>
              <h3 className="mb-2 text-[13px] font-semibold">Team activity</h3>
              <ul className="space-y-3 text-[13px] text-muted">
                {activity.slice(0, 6).map((a) => {
                  const name = members.get(a.actorId ?? "")?.name ?? "Automation";
                  return (
                    <li key={a.id} className="flex gap-2.5">
                      <Avatar id={a.actorId ?? "system"} name={name} size={20} />
                      <p className="min-w-0 flex-1 leading-snug">
                        <span className="font-medium text-ink">{name}</span> {describeActivity(a)}{" "}
                        <span className="text-xs whitespace-nowrap text-faint">{ago(a.createdAt)}</span>
                      </p>
                    </li>
                  );
                })}
              </ul>
              {role !== "GUEST" && (
                <Link className="mt-3 inline-block text-xs text-accent hover:underline" href={`/w/${ws}/activity`}>
                  All activity
                </Link>
              )}
            </section>
          )}
        </div>
      </div>
    </Page>
  );
}
