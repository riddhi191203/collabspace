"use client";
import { canProject } from "@collabspace/shared";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { useOpenTask, TaskDrawer } from "@/components/task-drawer";
import { Button, Dialog, Empty, Field, Input, Page, PriorityIcon, Select, Skeleton } from "@/components/ui";
import { shortDate, today } from "@/lib/format";
import { useMe, useProjects, useTasks, useTaskWrites } from "@/lib/queries";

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
          title="Your list is clear"
          body="Tasks assigned to you, from every project you can see, are collected here."
        />
      ) : (
        <ul className="px-2 sm:px-6">
          {list.map((t) => (
            <li key={t.id}>
              <button
                onClick={() => open(t.id)}
                className="row w-full border-b border-line py-2.5 text-left hover:bg-sunken"
              >
                <PriorityIcon priority={t.priority} />
                <span className="key w-16 shrink-0">{t.key}</span>
                <span
                  className={`min-w-0 flex-1 truncate ${t.category === "DONE" ? "text-faint line-through" : "font-medium"}`}
                >
                  {t.title}
                </span>
                {t.blocked && <span className="chip text-danger!">Blocked</span>}
                <span className="chip max-sm:hidden">{projects.find((p) => p.id === t.projectId)?.name}</span>
                <span
                  className={`w-14 text-right text-xs ${t.dueDate && t.dueDate < today() && t.category !== "DONE" ? "text-danger" : "text-muted"}`}
                >
                  {t.dueDate && shortDate(t.dueDate)}
                </span>
              </button>
            </li>
          ))}
        </ul>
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
