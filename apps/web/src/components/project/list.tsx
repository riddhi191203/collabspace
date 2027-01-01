"use client";
import { ArrowDown, ArrowUp, Columns3, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { PRIORITY_RANK, shortDate } from "@/lib/format";
import { useAction, useTasks, useTaskWrites } from "@/lib/queries";
import type { Status, Task } from "@/lib/types";
import { AssigneePicker, PrioritySelect } from "../pickers";
import { useOpenTask } from "../task-drawer";
import { Button, ConfirmButton, Empty, Input, Menu, Select } from "../ui";

const COLUMNS = {
  status: "Status",
  priority: "Priority",
  assignees: "Assignees",
  due: "Due",
  estimate: "Estimate",
} as const;
type Column = keyof typeof COLUMNS;
type Sort = "key" | "title" | "status" | "priority" | "due" | "estimate";
const PAGE = 50;

export function TaskList({
  projectId,
  statuses,
  tasks,
  editable,
}: {
  projectId: string;
  statuses: Status[];
  tasks: Task[];
  editable: boolean;
}) {
  const open = useOpenTask();
  const writes = useTaskWrites();
  const [sort, setSort] = useState<{ by: Sort; dir: 1 | -1 }>({ by: "key", dir: 1 });
  const [hidden, setHidden] = useState<Column[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [limit, setLimit] = useState(PAGE);
  const [trash, setTrash] = useState(false);
  const deleted = useTasks(projectId, "deleted=true");
  useEffect(() => setHidden(JSON.parse(localStorage.getItem("list:hidden") ?? "[]") as Column[]), []);

  const bulk = useAction(
    (body: object, ws) => api(`/w/${ws}/tasks-bulk`, { method: "POST", body: { ids: selected, ...body } }),
    {
      success: "Tasks updated",
      onDone: () => setSelected([]),
    },
  );
  const restore = useAction((id: string, ws) => api(`/w/${ws}/tasks/${id}/restore`, { method: "POST" }), {
    success: "Task restored",
  });

  const value = (t: Task): string | number => {
    if (sort.by === "title") return t.title.toLowerCase();
    if (sort.by === "status") return statuses.findIndex((s) => s.id === t.statusId);
    if (sort.by === "priority") return PRIORITY_RANK[t.priority];
    if (sort.by === "due") return t.dueDate ?? "9999";
    if (sort.by === "estimate") return t.estimateHours ?? -1;
    return Number(t.key.split("-").pop());
  };
  const rows = [...tasks].sort((a, b) => (value(a) < value(b) ? -sort.dir : value(a) > value(b) ? sort.dir : 0));
  const show = (c: Column) => !hidden.includes(c);
  const header = (by: Sort, label: string, cls = "") => (
    <th
      className={`px-2 py-2 font-medium ${cls}`}
      aria-sort={sort.by === by ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
    >
      <button className="row" onClick={() => setSort({ by, dir: sort.by === by ? (-sort.dir as 1 | -1) : 1 })}>
        {label}
        {sort.by === by && (sort.dir === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
      </button>
    </th>
  );

  return (
    <div className="p-3 sm:px-6">
      <div className="row mb-2 min-h-8 flex-wrap">
        {selected.length > 0 ? (
          <>
            <span className="text-[13px] font-semibold">{selected.length} selected</span>
            <Select
              className="w-36!"
              value=""
              aria-label="Set status"
              onChange={(e) => bulk.mutate({ statusId: e.target.value })}
            >
              <option value="">Set status…</option>
              {statuses.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            <div className="w-40">
              <AssigneePicker value={[]} onChange={(assigneeIds) => bulk.mutate({ assigneeIds })} />
            </div>
            <div className="w-36">
              <PrioritySelect
                value="NONE"
                onChange={(priority) => bulk.mutate({ priority })}
                aria-label="Set priority"
              />
            </div>
            <ConfirmButton label="Delete selected?" onConfirm={() => bulk.mutate({ delete: true })}>
              Delete
            </ConfirmButton>
          </>
        ) : (
          <span className="text-xs text-muted">{tasks.length} tasks</span>
        )}
        <span className="flex-1" />
        <Button variant="ghost" onClick={() => setTrash(!trash)} aria-pressed={trash}>
          <RotateCcw size={13} /> Deleted ({deleted.data?.length ?? 0})
        </Button>
        <Menu
          trigger={
            <Button variant="ghost">
              <Columns3 size={13} /> Columns
            </Button>
          }
          items={(Object.keys(COLUMNS) as Column[]).map((c) => ({
            label: COLUMNS[c],
            checked: show(c),
            onSelect: () => {
              const next = show(c) ? [...hidden, c] : hidden.filter((x) => x !== c);
              localStorage.setItem("list:hidden", JSON.stringify(next));
              setHidden(next);
            },
          }))}
        />
      </div>

      {trash ? (
        <ul className="panel divide-y divide-line">
          {(deleted.data ?? []).map((t) => (
            <li key={t.id} className="row p-2.5">
              <span className="key w-16">{t.key}</span>
              <span className="flex-1 truncate">{t.title}</span>
              {editable && <Button onClick={() => restore.mutate(t.id)}>Restore</Button>}
            </li>
          ))}
          {!deleted.data?.length && <li className="p-3 text-muted">Nothing has been deleted from this project.</li>}
        </ul>
      ) : rows.length === 0 ? (
        <Empty title="No tasks match" body="Clear the filters, or add the first task from the board." />
      ) : (
        <div className="panel scroll-thin overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[13px]">
            <thead className="border-b border-line text-xs text-muted">
              <tr>
                <th className="w-8 px-2">
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    checked={selected.length === rows.length && rows.length > 0}
                    onChange={(e) => setSelected(e.target.checked ? rows.slice(0, 100).map((r) => r.id) : [])}
                  />
                </th>
                {header("key", "ID", "w-20")}
                {header("title", "Title")}
                {show("status") && header("status", "Status", "w-36")}
                {show("priority") && header("priority", "Priority", "w-36")}
                {show("assignees") && <th className="w-40 px-2 font-medium">Assignees</th>}
                {show("due") && header("due", "Due", "w-36")}
                {show("estimate") && header("estimate", "Estimate", "w-24")}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map((t) => (
                <tr key={`${t.id}:${t.version}`} className="border-b border-line last:border-0 hover:bg-sunken/50">
                  <td className="px-2">
                    <input
                      type="checkbox"
                      aria-label={`Select ${t.key}`}
                      checked={selected.includes(t.id)}
                      onChange={() =>
                        setSelected((s) => (s.includes(t.id) ? s.filter((x) => x !== t.id) : [...s, t.id]))
                      }
                    />
                  </td>
                  <td className="key px-2">{t.key}</td>
                  <td className="px-2 py-1">
                    <button className="text-left font-medium hover:underline" onClick={() => open(t.id)}>
                      {t.title}
                    </button>
                    {t.parentId && <span className="chip ml-2">Subtask</span>}
                  </td>
                  {show("status") && (
                    <td className="px-2">
                      <Select
                        value={t.statusId}
                        disabled={!editable}
                        aria-label={`Status of ${t.key}`}
                        onChange={(e) => void writes.update(t, { statusId: e.target.value })}
                      >
                        {statuses.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </Select>
                    </td>
                  )}
                  {show("priority") && (
                    <td className="px-2">
                      <PrioritySelect
                        value={t.priority}
                        disabled={!editable}
                        onChange={(priority) => void writes.update(t, { priority })}
                      />
                    </td>
                  )}
                  {show("assignees") && (
                    <td className="px-2">
                      <AssigneePicker
                        value={t.assigneeIds}
                        disabled={!editable}
                        onChange={(assigneeIds) => void writes.update(t, { assigneeIds })}
                      />
                    </td>
                  )}
                  {show("due") && (
                    <td className="px-2">
                      {editable ? (
                        <Input
                          type="date"
                          value={t.dueDate ?? ""}
                          aria-label={`Due date of ${t.key}`}
                          onChange={(e) => void writes.update(t, { dueDate: e.target.value || null })}
                        />
                      ) : (
                        t.dueDate && shortDate(t.dueDate)
                      )}
                    </td>
                  )}
                  {show("estimate") && (
                    <td className="px-2 text-muted">{t.estimateHours !== null ? `${t.estimateHours}h` : ""}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!trash && rows.length > limit && (
        <Button className="mt-3" onClick={() => setLimit(limit + PAGE)}>
          Show {Math.min(PAGE, rows.length - limit)} more
        </Button>
      )}
    </div>
  );
}
