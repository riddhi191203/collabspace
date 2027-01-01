"use client";
import { ago, describeActivity, shortDate, today } from "@/lib/format";
import { useMemberMap, useWsQuery } from "@/lib/queries";
import type { Activity, ProjectDetail, Task } from "@/lib/types";
import { AvatarStack } from "../pickers";
import { useOpenTask } from "../task-drawer";
import { Avatar, cx } from "../ui";

export function Overview({ project, tasks }: { project: ProjectDetail; tasks: Task[] }) {
  const open = useOpenTask();
  const members = useMemberMap();
  const activity = useWsQuery<Activity[]>(["activity", project.id], `/activity?projectId=${project.id}`);
  const live = tasks.filter((t) => t.category !== "CANCELLED");
  const done = live.filter((t) => t.category === "DONE").length;
  const overdue = live.filter((t) => t.category !== "DONE" && t.dueDate && t.dueDate < today());
  const blocked = live.filter((t) => t.blocked && t.category !== "DONE");
  const upcoming = live
    .filter((t) => t.category !== "DONE" && t.dueDate && t.dueDate >= today())
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
    .slice(0, 6);
  const percent = live.length ? Math.round((done / live.length) * 100) : 0;
  // Health is a stated rule, not a guess.
  const share = live.length ? (overdue.length + blocked.length) / live.length : 0;
  const health =
    share > 0.25
      ? ["At risk", "text-danger"]
      : share > 0.08
        ? ["Needs attention", "text-warn"]
        : ["On track", "text-ok"];
  const load = new Map<string, number>();
  for (const t of live.filter((t) => t.category !== "DONE"))
    for (const a of t.assigneeIds) load.set(a, (load.get(a) ?? 0) + 1);

  return (
    <div className="grid gap-8 p-4 sm:p-6 lg:grid-cols-[1.6fr_1fr]">
      <div className="space-y-8">
        <section>
          <p className="max-w-2xl whitespace-pre-wrap text-muted">
            {project.description || "No description yet. Add one in project settings."}
          </p>
          <div className="mt-4 flex items-end gap-4">
            <span className="font-display text-5xl font-bold tracking-tight">{percent}%</span>
            <span className="pb-1.5 text-muted">
              {done} of {live.length} tasks done
            </span>
          </div>
          <div
            className="mt-2 h-2 overflow-hidden rounded-full bg-sunken"
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Project progress"
          >
            <div className="h-full bg-accent transition-[width] duration-500" style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-2 text-[13px]">
            <b className={health[1]}>{health[0]}</b>
            <span className="text-muted">
              {" "}
              · {overdue.length} overdue, {blocked.length} blocked
              {project.targetDate ? `, target ${shortDate(project.targetDate)}` : ""}
            </span>
          </p>
        </section>
        <section>
          <h2 className="mb-2 font-semibold">Upcoming deadlines</h2>
          {upcoming.length === 0 && <p className="text-muted">No dated work ahead.</p>}
          {upcoming.map((t) => (
            <button
              key={t.id}
              onClick={() => open(t.id)}
              className="row w-full border-b border-line py-2 text-left hover:bg-sunken"
            >
              <span className="key w-16">{t.key}</span>
              <span className="flex-1 truncate">{t.title}</span>
              <AvatarStack ids={t.assigneeIds} size={18} />
              <span className="w-16 text-right text-xs text-muted">{shortDate(t.dueDate!)}</span>
            </button>
          ))}
        </section>
        <section>
          <h2 className="mb-2 font-semibold">Recent activity</h2>
          <ul className="space-y-1.5 text-[13px]">
            {(activity.data ?? []).slice(0, 10).map((a) => (
              <li key={a.id}>
                <b>{members.get(a.actorId ?? "")?.name ?? "Automation"}</b> {describeActivity(a)}{" "}
                <span className="text-faint">{ago(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <div className="space-y-8">
        <section>
          <h2 className="mb-2 font-semibold">Milestones</h2>
          {project.milestones.length === 0 && <p className="text-muted">No milestones.</p>}
          {project.milestones.map((m) => {
            const mine = live.filter((t) => t.milestoneId === m.id);
            const d = mine.filter((t) => t.category === "DONE").length;
            return (
              <div key={m.id} className="mb-3">
                <div className="row justify-between text-[13px]">
                  <span className={cx("font-medium", m.done && "line-through")}>◆ {m.name}</span>
                  <span className={cx("text-xs", !m.done && m.dueDate < today() ? "text-danger" : "text-muted")}>
                    {shortDate(m.dueDate)}
                  </span>
                </div>
                <div className="mt-1 h-1 rounded-full bg-sunken">
                  <div
                    className="h-full rounded-full bg-[#a8326e]"
                    style={{ width: `${mine.length ? (d / mine.length) * 100 : 0}%` }}
                  />
                </div>
                <p className="key">
                  {d}/{mine.length} tasks
                </p>
              </div>
            );
          })}
        </section>
        <section>
          <h2 className="mb-2 font-semibold">Team and open work</h2>
          {project.members.map((m) => (
            <div key={m.userId} className="row py-1">
              <Avatar id={m.userId} name={members.get(m.userId)?.name ?? "?"} />
              <span className="flex-1">{members.get(m.userId)?.name}</span>
              <span className="chip">{m.role.toLowerCase()}</span>
              <span className="key w-16 text-right">{load.get(m.userId) ?? 0} open</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
