"use client";
import { addDays, canProject } from "@collabspace/shared";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CircleCheck, Plus } from "lucide-react";
import { useOpenTask, TaskDrawer } from "@/components/task-drawer";
import { Button, cx, Dialog, Empty, Field, Input, Page, PriorityIcon, Select, Skeleton } from "@/components/ui";
import { shortDate, today } from "@/lib/format";
import { useMe, useProjects, useTasks, useTaskWrites } from "@/lib/queries";
import type { Task } from "@/lib/types";

export default function MyTasksPage() {
  return (
    <Suspense fallback={<Skeleton />}>
      <MyTasks />
    </Suspense>
  );
}

function MyTasks() {
  const params = useSearchParams();
  const tasks = useTasks(undefined, "assignee=me");
  const projects = useProjects().data ?? [];
  const me = useMe();
  const writes = useTaskWrites();
  const open = useOpenTask();
  const [creating, setCreating] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const writable = projects.filter((p) => !p.archived && canProject(p.role, "task:create"));
  useEffect(() => setCreating(params.get("new") === "1"), [params]);

  if (tasks.isPending) return <Skeleton />;
  const list = (tasks.data ?? [])
    .filter((t) => showDone || (t.category !== "DONE" && t.category !== "CANCELLED"))
    .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
  return (
    <Page
      title="My tasks"
      actions={
        <>
          <label className="row text-xs text-muted">
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show completed
          </label>
          <Button variant="primary" onClick={() => setCreating(true)} disabled={!writable.length}>
            <Plus size={14} /> New task
          </Button>
        </>
      }
    >
      {list.length === 0 ? (
        <Empty
          icon={<CircleCheck size={18} />}
          title="Your list is clear"
          body="Tasks assigned to you, from every project you can see, are collected here."
        />
      ) : (
        <div className="space-y-5 py-4 sm:px-6">
          {dueGroups(list).map(([label, group]) => (
            <section key={label} aria-label={label}>
              <h2 className={cx("section-title mb-1.5 px-4 sm:px-0", label === "Overdue" && "text-danger")}>
                {label} <span className="text-xs font-normal text-faint">{group.length}</span>
              </h2>
              <ul className="overflow-hidden border-y border-line bg-surface sm:rounded-lg sm:border-x">
                {group.map((t) => (
                  <li key={t.id} className="border-b border-line last:border-0">
                    <button
                      onClick={() => open(t.id)}
                      className="row min-h-11 w-full px-4 py-2 text-left hover:bg-sunken sm:px-3"
                    >
                      <PriorityIcon priority={t.priority} />
                      <span className="key w-16 shrink-0 max-sm:hidden">{t.key}</span>
                      <span
                        className={cx(
                          "min-w-0 flex-1 truncate",
                          t.category === "DONE" ? "text-faint line-through" : "font-medium",
                        )}
                      >
                        {t.title}
                      </span>
                      {t.blocked && <span className="chip text-danger!">Blocked</span>}
                      <span className="max-w-40 truncate text-xs text-muted max-sm:hidden">
                        {projects.find((p) => p.id === t.projectId)?.name}
                      </span>
                      <span
                        className={cx(
                          "w-14 shrink-0 text-right text-xs",
                          label === "Overdue" ? "font-medium text-danger" : "text-muted",
                        )}
                      >
                        {t.dueDate && shortDate(t.dueDate)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      <Dialog open={creating} onClose={() => setCreating(false)} title="New task">
        {!writable.length ? (
          <p className="text-muted">Create a project first, then add tasks to it.</p>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void writes
                .create(String(f.get("project")), {
                  title: String(f.get("title")).trim(),
                  assigneeIds: [me.data!.user.id],
                  dueDate: f.get("due") || null,
                })
                .then((ok) => ok && setCreating(false));
            }}
          >
            <Field label="Title">
              <Input name="title" required autoFocus maxLength={300} />
            </Field>
            <Field label="Project">
              <Select name="project">
                {writable.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Due date (optional)">
              <Input type="date" name="due" />
            </Field>
            <Button type="submit" variant="primary">
              Create task
            </Button>
          </form>
        )}
      </Dialog>
      {params.get("task") && <TaskDrawer taskId={params.get("task")!} />}
    </Page>
  );
}

function dueGroups(tasks: Task[]) {
  const now = today();
  const week = addDays(now, 7);
  const open = (t: Task) => t.category !== "DONE" && t.category !== "CANCELLED";
  const groups: [string, (t: Task) => boolean][] = [
    ["Overdue", (t) => open(t) && !!t.dueDate && t.dueDate < now],
    ["Today", (t) => open(t) && t.dueDate === now],
    ["Next 7 days", (t) => open(t) && !!t.dueDate && t.dueDate > now && t.dueDate <= week],
    ["Later", (t) => open(t) && !!t.dueDate && t.dueDate > week],
    ["No date", (t) => open(t) && !t.dueDate],
    ["Completed", (t) => !open(t)],
  ];
  return groups.map(([label, match]) => [label, tasks.filter(match)] as const).filter(([, list]) => list.length > 0);
}
