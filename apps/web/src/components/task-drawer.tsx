"use client";
import { canProject } from "@collabspace/shared";
import { ExternalLink, Play, Square, Trash2, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { api, errorText } from "@/lib/api";
import { ago, describeActivity, fieldName, shortDate, today } from "@/lib/format";
import {
  useAction,
  useLabels,
  useMemberMap,
  useProject,
  useProjects,
  useTasks,
  useTaskWrites,
  useWsId,
  useWsQuery,
} from "@/lib/queries";
import type { TaskDetail } from "@/lib/types";
import { Comments } from "./comments";
import { FieldInput } from "./custom-fields";
import { MarkdownField } from "./editor";
import { FileList, UploadButton } from "./files";
import { AssigneePicker, MultiPicker, PrioritySelect } from "./pickers";
import { Avatar, Button, ConfirmButton, Dot, Drawer, ErrorState, Input, Menu, Select, Skeleton } from "./ui";

const revisionValue = (v: unknown) =>
  (v && typeof v === "object" && !Array.isArray(v) ? Object.values(v).join(", ") : String(v ?? "")).slice(0, 60) ||
  "empty";

export function useOpenTask() {
  const router = useRouter();
  const path = usePathname();
  return (id: string | null) => {
    const params = new URLSearchParams(window.location.search);
    if (id) params.set("task", id);
    else params.delete("task");
    router.push(`${path}${params.size ? `?${params}` : ""}`, { scroll: false });
  };
}

export function TaskDrawer({ taskId }: { taskId: string }) {
  const open = useOpenTask();
  const ws = useWsId();
  const task = useWsQuery<TaskDetail>(["task", taskId], `/tasks/${taskId}`, { offline: true });
  return (
    <Drawer
      open
      onClose={() => open(null)}
      title={task.data?.key ?? "Task"}
      actions={
        task.data && (
          <a
            className="btn btn-ghost btn-icon"
            href={`/w/${ws}/p/${task.data.projectId}/t/${taskId}`}
            aria-label="Open as full page"
          >
            <ExternalLink size={14} />
          </a>
        )
      }
    >
      {task.isPending ? (
        <Skeleton rows={7} />
      ) : task.error || !task.data ? (
        <ErrorState error={task.error} />
      ) : (
        <TaskBody task={task.data} onClose={() => open(null)} />
      )}
    </Drawer>
  );
}

export function TaskBody({ task, onClose }: { task: TaskDetail; onClose: () => void }) {
  const ws = useWsId();
  const open = useOpenTask();
  const writes = useTaskWrites();
  const project = useProject(task.projectId).data;
  const projects = useProjects().data ?? [];
  const labels = useLabels().data ?? [];
  const siblings = useTasks(task.projectId).data ?? [];
  const members = useMemberMap();
  const [title, setTitle] = useState<string | null>(null);
  const [checkText, setCheckText] = useState("");
  const [subtask, setSubtask] = useState("");
  const [labelName, setLabelName] = useState("");
  const [minutes, setMinutes] = useState("");
  const edit = canProject(project?.role ?? null, "task:update");
  const comment = canProject(project?.role ?? null, "comment:create");
  const base = `/w/${ws}/tasks/${task.id}`;
  const call = useAction(
    ({ path, method = "POST", body }: { path: string; method?: "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown }) =>
      api(`${base}${path}`, { method, body }),
  );
  const set = (changes: Parameters<typeof writes.update>[1]) => void writes.update(task, changes);
  const number = (v: string) => (v.trim() === "" ? null : Math.max(0, Number(v)));
  const running = task.timeEntries.find((e) => e.startedAt);
  const logged = task.timeEntries.reduce((s, e) => s + e.minutes, 0);

  const prop = (label: string, node: React.ReactNode) => (
    <div className="grid min-h-8 min-w-0 grid-cols-[84px_minmax(0,1fr)] items-center gap-2 max-sm:grid-cols-1 max-sm:content-start max-sm:gap-0">
      <span className="truncate text-xs text-muted max-sm:px-2.5">{label}</span>
      {node}
    </div>
  );
  const section = "border-t border-line pt-4";
  const heading = "section-title mb-2";

  return (
    // Title, then properties, then the rest. Wide screens move the properties to the side.
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-x-6 gap-y-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_280px] lg:grid-rows-[auto_1fr]">
      <div className="min-w-0 space-y-3">
        <textarea
          aria-label="Title"
          className="autosize block w-full resize-none rounded-md bg-transparent text-xl leading-snug font-semibold tracking-tight outline-offset-4"
          rows={Math.max(1, Math.ceil((title ?? task.title).length / 50))}
          readOnly={!edit}
          value={title ?? task.title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), e.currentTarget.blur())}
          onBlur={() => {
            if (title?.trim() && title.trim() !== task.title) set({ title: title.trim() });
            setTitle(null);
          }}
        />
        {task.blocked && (
          <p className="rounded-md bg-danger-soft px-3 py-1.5 text-xs font-medium text-danger">
            Blocked: finish the tasks below first.
          </p>
        )}
      </div>

      <div className="min-w-0 space-y-4 max-lg:order-last lg:col-start-1">
        <MarkdownField
          value={task.description}
          readOnly={!edit}
          placeholder="Add detail, acceptance criteria or links"
          onSave={(description) => set({ description })}
        />

        <div className={section}>
          <h3 className={heading}>
            Checklist{" "}
            {task.checklist.length > 0 && (
              <span className="key">
                {task.checklistDone}/{task.checklist.length}
              </span>
            )}
          </h3>
          {task.checklist.length > 0 && (
            <div className="mb-2 h-1 overflow-hidden rounded-full bg-sunken" aria-hidden>
              <div
                className="h-full bg-ok transition-[width]"
                style={{ width: `${(task.checklistDone / task.checklist.length) * 100}%` }}
              />
            </div>
          )}
          {task.checklist.map((item) => (
            <div key={item.id} className="group row min-h-7 rounded-md px-1 hover:bg-sunken/70 pointer-coarse:min-h-10">
              <input
                type="checkbox"
                checked={item.done}
                disabled={!edit}
                aria-label={item.text}
                onChange={() =>
                  call.mutate({ path: `/checklist/${item.id}`, method: "PATCH", body: { done: !item.done } })
                }
              />
              <span className={item.done ? "flex-1 text-faint line-through" : "flex-1"}>{item.text}</span>
              {edit && (
                <button
                  aria-label={`Remove ${item.text}`}
                  className="text-faint opacity-0 group-hover:opacity-100 focus:opacity-100 pointer-coarse:opacity-100"
                  onClick={() => call.mutate({ path: `/checklist/${item.id}`, method: "DELETE" })}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          ))}
          {edit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (checkText.trim()) call.mutate({ path: "/checklist", body: { text: checkText } });
                setCheckText("");
              }}
            >
              <Input
                value={checkText}
                onChange={(e) => setCheckText(e.target.value)}
                placeholder="Add an item and press Enter"
                aria-label="New checklist item"
                className="quiet mt-1"
              />
            </form>
          )}
        </div>

        <div className={section}>
          <h3 className={heading}>Subtasks</h3>
          {task.subtasks.map((s) => (
            <button
              key={s.id}
              onClick={() => open(s.id)}
              className="row w-full rounded-md px-1 py-1 text-left hover:bg-sunken"
            >
              <span className="key w-16">{s.key}</span>
              <span className={s.category === "DONE" ? "flex-1 text-faint line-through" : "flex-1"}>{s.title}</span>
            </button>
          ))}
          {edit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (subtask.trim()) void writes.create(task.projectId, { title: subtask.trim(), parentId: task.id });
                setSubtask("");
              }}
            >
              <Input
                value={subtask}
                onChange={(e) => setSubtask(e.target.value)}
                placeholder="Add a subtask and press Enter"
                aria-label="New subtask"
                className="quiet mt-1"
              />
            </form>
          )}
        </div>

        <div className={section}>
          <h3 className={heading}>Dependencies</h3>
          {task.dependencies.map((d) => (
            <div key={d.task.id} className="row py-0.5">
              <span className="chip w-20 justify-center">
                {d.relation === "BLOCKS" ? "Blocks" : d.relation === "BLOCKED_BY" ? "Blocked by" : "Related"}
              </span>
              <button className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => open(d.task.id)}>
                <span className="key mr-2">{d.task.key}</span>
                {d.task.title}
              </button>
              {edit && (
                <button
                  aria-label={`Unlink ${d.task.key}`}
                  onClick={() => call.mutate({ path: `/dependencies/${d.task.id}`, method: "DELETE" })}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          ))}
          {edit && (
            <div className="quiet mt-1 flex flex-wrap gap-1 text-muted">
              {(["BLOCKED_BY", "BLOCKS", "RELATES"] as const).map((type) => (
                <Select
                  key={type}
                  className="w-auto! max-w-48 text-muted"
                  value=""
                  aria-label={`Add ${type.toLowerCase().replace("_", " ")} link`}
                  onChange={(e) =>
                    e.target.value && call.mutate({ path: "/dependencies", body: { targetId: e.target.value, type } })
                  }
                >
                  <option value="">
                    {type === "BLOCKS" ? "+ Blocks…" : type === "BLOCKED_BY" ? "+ Blocked by…" : "+ Related…"}
                  </option>
                  {siblings
                    .filter((t) => t.id !== task.id && !task.dependencies.some((d) => d.task.id === t.id))
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.key} {t.title}
                      </option>
                    ))}
                </Select>
              ))}
            </div>
          )}
        </div>

        <div className={section}>
          <h3 className={heading}>Files</h3>
          <FileList files={task.attachments} canDelete={edit} />
          {edit && (
            <div className="mt-2">
              <UploadButton query={`taskId=${task.id}`} />
            </div>
          )}
        </div>

        {task.links.length > 0 && (
          <div className={section}>
            <h3 className={heading}>GitHub</h3>
            {task.links.map((l) => (
              <a
                key={l.id}
                href={l.url}
                target="_blank"
                rel="noreferrer noopener"
                className="row py-0.5 hover:underline"
              >
                <span className="chip">{l.state}</span>
                <span className="key">{l.ref}</span>
                <span className="truncate">{l.title}</span>
              </a>
            ))}
          </div>
        )}

        <div className={section}>
          <h3 className={heading}>Comments</h3>
          <Comments
            comments={task.comments}
            canComment={comment}
            onAdd={async (body, mentionIds) => {
              try {
                await call.mutateAsync({ path: "/comments", body: { body, mentionIds } });
              } catch (e) {
                throw new Error(errorText(e));
              }
            }}
          />
        </div>

        <details className={section}>
          <summary className="cursor-pointer text-[13px] font-semibold">History and activity</summary>
          <ul className="mt-2 space-y-1 text-xs text-muted">
            {task.history.map((h) => (
              <li key={h.id}>
                <span className="font-medium text-ink">{members.get(h.actorId ?? "")?.name ?? "Automation"}</span>{" "}
                {describeActivity(h)} · {ago(h.createdAt)}
                {h.detail.reason && <span> ({h.detail.reason})</span>}
              </li>
            ))}
          </ul>
          <h4 className="mt-3 mb-1 text-xs font-semibold">Revisions</h4>
          <ul className="space-y-1">
            {task.versions.map((v, i) => {
              const previous = task.versions[i + 1];
              const changed = previous
                ? Object.keys(v.snapshot).filter(
                    (k) => JSON.stringify(v.snapshot[k]) !== JSON.stringify(previous.snapshot[k]),
                  )
                : [];
              return (
                <li key={v.version} className="row text-xs">
                  <span className="key w-7">v{v.version}</span>
                  <details className="min-w-0 flex-1">
                    <summary className="cursor-pointer truncate">
                      {members.get(v.authorId ?? "")?.name ?? "System"}, {ago(v.createdAt)}
                      {v.reason ? `: ${v.reason}` : ""}
                    </summary>
                    {changed.length === 0 && <p className="text-muted">First recorded version</p>}
                    {changed.map((k) => (
                      <p key={k} className="text-muted">
                        <b>{fieldName(k)}</b>: <del>{revisionValue(previous!.snapshot[k])}</del> →{" "}
                        {revisionValue(v.snapshot[k])}
                      </p>
                    ))}
                  </details>
                  {edit && v.version !== task.version && i !== 0 && (
                    <Button variant="ghost" onClick={() => call.mutate({ path: `/versions/${v.version}/restore` })}>
                      Restore
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      </div>

      <aside
        className="quiet space-y-1 self-start max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-2 max-sm:gap-y-1 max-sm:space-y-0 max-lg:border-y max-lg:border-line max-lg:py-3 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:border-l lg:border-line lg:pl-4"
        aria-label="Properties"
      >
        {prop(
          "Status",
          <Select
            value={task.statusId}
            disabled={!edit}
            aria-label="Status"
            onChange={(e) => set({ statusId: e.target.value })}
          >
            {project?.statuses.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>,
        )}
        {prop(
          "Priority",
          <PrioritySelect value={task.priority} disabled={!edit} onChange={(priority) => set({ priority })} />,
        )}
        {prop(
          "Assignees",
          <AssigneePicker value={task.assigneeIds} disabled={!edit} onChange={(assigneeIds) => set({ assigneeIds })} />,
        )}
        {prop(
          "Labels",
          <MultiPicker
            label="Labels"
            selected={task.labelIds}
            options={labels}
            disabled={!edit}
            onChange={(labelIds) => set({ labelIds })}
          >
            {task.labelIds.length ? (
              labels
                .filter((l) => task.labelIds.includes(l.id))
                .map((l) => (
                  <span key={l.id} className="chip">
                    <Dot color={l.color} />
                    {l.name}
                  </span>
                ))
            ) : (
              <span className="text-faint">Add label</span>
            )}
          </MultiPicker>,
        )}
        {edit && (
          <form
            className="pl-[92px] max-sm:self-end max-sm:pl-0"
            onSubmit={(e) => {
              e.preventDefault();
              if (!labelName.trim()) return;
              const color = ["#b4232f", "#8f5b0a", "#17724a", "#2745d6", "#0e6a8a", "#a8326e"][labels.length % 6]!;
              void api<{ id: string }>(`/w/${ws}/labels`, { method: "POST", body: { name: labelName.trim(), color } })
                .then((l) => writes.update(task, { labelIds: [...new Set([...task.labelIds, l.id])] }))
                .catch((err) => toast.error(errorText(err)));
              setLabelName("");
            }}
          >
            <Input
              value={labelName}
              onChange={(e) => setLabelName(e.target.value)}
              placeholder="+ New label"
              aria-label="Create label"
            />
          </form>
        )}
        {project?.fields?.map((f) => (
          <div key={f.id}>
            {prop(
              f.name,
              <FieldInput
                field={f}
                value={task.fields?.[f.id]}
                disabled={!edit}
                onChange={(value) => set({ fields: { [f.id]: value } })}
              />,
            )}
          </div>
        ))}
        {prop(
          "Start",
          <Input
            type="date"
            value={task.startDate ?? ""}
            disabled={!edit}
            aria-label="Start date"
            onChange={(e) => set({ startDate: e.target.value || null })}
          />,
        )}
        {prop(
          "Due",
          <Input
            type="date"
            value={task.dueDate ?? ""}
            disabled={!edit}
            aria-label="Due date"
            onChange={(e) => set({ dueDate: e.target.value || null })}
          />,
        )}
        {prop(
          "Estimate",
          <Input
            key={`e${task.version}`}
            type="number"
            min={0}
            step={0.5}
            defaultValue={task.estimateHours ?? ""}
            disabled={!edit}
            aria-label="Estimate in hours"
            placeholder="No estimate"
            onBlur={(e) =>
              number(e.target.value) !== task.estimateHours && set({ estimateHours: number(e.target.value) })
            }
          />,
        )}
        {prop(
          "Points",
          <Input
            key={`p${task.version}`}
            type="number"
            min={0}
            step={1}
            defaultValue={task.storyPoints ?? ""}
            disabled={!edit}
            aria-label="Story points"
            placeholder="None"
            onBlur={(e) =>
              number(e.target.value) !== task.storyPoints &&
              set({ storyPoints: number(e.target.value) === null ? null : Math.round(number(e.target.value)!) })
            }
          />,
        )}
        {prop(
          "Sprint",
          <Select
            value={task.sprintId ?? ""}
            disabled={!edit}
            aria-label="Sprint"
            onChange={(e) => set({ sprintId: e.target.value || null })}
          >
            <option value="">Backlog</option>
            {project?.sprints
              .filter((s) => !s.completedAt || s.id === task.sprintId)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </Select>,
        )}
        {prop(
          "Milestone",
          <Select
            value={task.milestoneId ?? ""}
            disabled={!edit}
            aria-label="Milestone"
            onChange={(e) => set({ milestoneId: e.target.value || null })}
          >
            <option value="">None</option>
            {project?.milestones.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>,
        )}
        {prop(
          "Repeats",
          <Select
            value={task.recurrence ? `${task.recurrence.every}:${task.recurrence.unit}` : ""}
            disabled={!edit}
            aria-label="Recurrence"
            onChange={(e) => {
              const [every, unit] = e.target.value.split(":");
              set({ recurrence: e.target.value ? { every: Number(every), unit: unit as "day" } : null });
            }}
          >
            <option value="">Never</option>
            <option value="1:day">Daily</option>
            <option value="1:week">Weekly</option>
            <option value="2:week">Every 2 weeks</option>
            <option value="1:month">Monthly</option>
          </Select>,
        )}

        <div className={`${section} mt-3 max-sm:col-span-2`}>
          <div className="row justify-between">
            <span className="text-xs text-muted">
              Time logged{" "}
              <b className="text-ink">
                {Math.floor(logged / 60)}h {logged % 60}m
              </b>
            </span>
            {edit && (
              <Button onClick={() => call.mutate({ path: "/timer" })}>
                {running ? (
                  <>
                    <Square size={12} /> Stop
                  </>
                ) : (
                  <>
                    <Play size={12} /> Timer
                  </>
                )}
              </Button>
            )}
          </div>
          {edit && (
            <form
              className="mt-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (Number(minutes) > 0)
                  call.mutate({ path: "/time", body: { minutes: Math.round(Number(minutes)), date: today() } });
                setMinutes("");
              }}
            >
              <Input
                type="number"
                min={1}
                max={1440}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                placeholder="Minutes"
                aria-label="Minutes to log"
              />
              <Button type="submit">Log</Button>
            </form>
          )}
          <ul className="mt-2 space-y-0.5 text-xs text-muted">
            {task.timeEntries.slice(0, 5).map((t) => (
              <li key={t.id} className="row">
                <Avatar id={t.userId} name={members.get(t.userId)?.name ?? "?"} size={16} />
                <span className="flex-1">{t.startedAt ? "Running" : `${t.minutes}m on ${shortDate(t.date)}`}</span>
                {edit && (
                  <button
                    aria-label="Delete time entry"
                    onClick={() => call.mutate({ path: `/time/${t.id}`, method: "DELETE" })}
                  >
                    <X size={12} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div className={`${section} mt-3 flex flex-wrap gap-1 max-sm:col-span-2`}>
          <Button
            variant="ghost"
            onClick={() => call.mutate({ path: "/follow", method: "PUT", body: { following: !task.following } })}
          >
            {task.following ? "Unfollow" : "Follow"}
          </Button>
          {edit && (
            <Button
              variant="ghost"
              onClick={() => call.mutate({ path: "/duplicate" }, { onSuccess: () => toast.success("Task duplicated") })}
            >
              Duplicate
            </Button>
          )}
          {edit && projects.length > 1 && (
            <Menu
              trigger={<Button variant="ghost">Move to…</Button>}
              items={projects
                .filter((p) => p.id !== task.projectId && !p.archived)
                .map((p) => ({
                  label: p.name,
                  onSelect: () => call.mutate({ path: "/transfer", body: { projectId: p.id } }),
                }))}
            />
          )}
          {edit && (
            <ConfirmButton
              variant="quiet-danger"
              label="Delete task?"
              onConfirm={() =>
                call.mutate(
                  { path: "", method: "DELETE" },
                  {
                    onSuccess: () => {
                      toast.success("Task deleted. Restore it from the list view.");
                      onClose();
                    },
                  },
                )
              }
            >
              <Trash2 size={13} /> Delete
            </ConfirmButton>
          )}
        </div>
      </aside>
    </div>
  );
}
