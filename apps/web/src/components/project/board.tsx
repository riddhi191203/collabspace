"use client";
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  CalendarDays,
  ChevronRight,
  CircleSlash,
  CloudOff,
  ListChecks,
  MessageSquare,
  MoreHorizontal,
  Plus,
} from "lucide-react";
import { useState } from "react";
import { PRIORITY_LABEL, shortDate, today } from "@/lib/format";
import { useLabels, useMemberMap, useTaskWrites } from "@/lib/queries";
import { useSync } from "@/lib/offline";
import type { Status, Task } from "@/lib/types";
import { AvatarStack } from "../pickers";
import { useOpenTask } from "../task-drawer";
import { Button, cx, Dot, Input, Menu, PriorityIcon } from "../ui";

export function TaskCard({ task, dragging }: { task: Task; dragging?: boolean }) {
  const labels = useLabels().data ?? [];
  const overdue = task.dueDate && task.dueDate < today() && task.category !== "DONE";
  const meta = "inline-flex items-center gap-1 whitespace-nowrap";
  return (
    <div
      className={cx(
        "rounded-lg border border-line bg-surface p-3 text-left transition-[border-color,box-shadow] duration-100 group-hover:border-line-strong group-hover:shadow-sm",
        dragging && "rotate-1 shadow-lg",
        task.pending && "border-dashed",
      )}
    >
      <p
        className={cx(
          "pr-5 text-[13px] leading-snug font-medium break-words pointer-coarse:pr-9",
          task.category === "DONE" && "text-muted",
        )}
      >
        {task.title}
      </p>
      <div className="mt-2 flex items-end gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted">
          <span className={meta}>
            <PriorityIcon priority={task.priority} />
            <span className="key">{task.key}</span>
          </span>
          {task.pending && (
            <span className={cx(meta, "text-warn")}>
              <CloudOff size={12} /> Not synced
            </span>
          )}
          {task.blocked && (
            <span className={cx(meta, "font-medium text-danger")}>
              <CircleSlash size={12} /> Blocked
            </span>
          )}
          {task.dueDate && (
            <span className={cx(meta, overdue && "font-medium text-danger")}>
              <CalendarDays size={12} aria-hidden />
              {shortDate(task.dueDate)}
              {overdue && <span className="sr-only">, overdue</span>}
            </span>
          )}
          {task.subtaskCount > 0 && (
            <span className={meta}>
              <ListChecks size={12} />
              {task.subtaskDone}/{task.subtaskCount}
            </span>
          )}
          {task.commentCount > 0 && (
            <span className={meta}>
              <MessageSquare size={12} />
              {task.commentCount}
            </span>
          )}
          {labels
            .filter((l) => task.labelIds.includes(l.id))
            .map((l) => (
              <span key={l.id} className={meta}>
                <Dot color={l.color} className="size-2!" />
                {l.name}
              </span>
            ))}
        </div>
        <AvatarStack ids={task.assigneeIds} size={20} />
      </div>
    </div>
  );
}

function SortableCard({
  task,
  disabled,
  statuses,
  onMove,
}: {
  task: Task;
  disabled: boolean;
  statuses: Status[];
  onMove: (statusId: string) => void;
}) {
  const open = useOpenTask();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: disabled || task.pending,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.35 : 1 }}
      className="group relative touch-manipulation"
    >
      <div
        {...attributes}
        {...listeners}
        className="rounded-lg"
        onClick={() => !task.pending && open(task.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter") open(task.id);
          else listeners?.onKeyDown?.(e);
        }}
      >
        <TaskCard task={task} />
      </div>
      {!disabled && !task.pending && (
        // Keyboard and touch alternative to dragging.
        <div className="absolute top-1.5 right-1.5 pointer-coarse:top-0.5 pointer-coarse:right-0.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
          <Menu
            trigger={
              <button
                className="btn btn-ghost btn-icon h-6! w-6! bg-surface! text-faint"
                aria-label={`Move ${task.key}`}
              >
                <MoreHorizontal size={14} />
              </button>
            }
            items={statuses
              .filter((s) => s.id !== task.statusId)
              .map((s) => ({ label: `Move to ${s.name}`, onSelect: () => onMove(s.id) }))}
          />
        </div>
      )}
    </li>
  );
}

function Column({
  status,
  lane,
  tasks,
  statuses,
  projectId,
  editable,
  collapsed,
  onToggle,
  onMove,
}: {
  status: Status;
  lane: string;
  tasks: Task[];
  statuses: Status[];
  projectId: string;
  editable: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onMove: (task: Task, statusId: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `${status.id}|${lane}` });
  const writes = useTaskWrites();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  if (collapsed)
    return (
      <button
        onClick={onToggle}
        className="flex w-9 shrink-0 flex-col items-center gap-2 self-stretch rounded-lg bg-sunken py-2"
        aria-label={`Expand ${status.name}`}
      >
        <ChevronRight size={14} />
        <span className="text-xs font-semibold [writing-mode:vertical-rl]">
          {status.name} {tasks.length}
        </span>
      </button>
    );
  return (
    <section
      ref={setNodeRef}
      aria-label={status.name}
      className={cx(
        "flex w-[min(272px,82vw)] shrink-0 snap-start flex-col rounded-lg transition-colors xl:min-w-[208px] xl:max-w-[320px] xl:shrink xl:flex-1",
        isOver && "bg-accent-soft/60",
      )}
    >
      <header className="sticky top-0 z-[1] flex items-center gap-2 bg-bg pb-2 pl-1">
        <Dot color={status.color} />
        <button onClick={onToggle} className="text-[13px] font-semibold" title="Collapse column">
          {status.name}
        </button>
        <span className="text-xs text-faint tabular-nums">{tasks.length}</span>
        <span className="flex-1" />
        {editable && (
          <button
            onClick={() => setAdding(true)}
            aria-label={`Add task to ${status.name}`}
            className="btn btn-ghost btn-icon h-6! w-6! text-muted"
          >
            <Plus size={15} />
          </button>
        )}
      </header>
      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <ul className={cx("space-y-2", !(adding && tasks.length === 0) && "min-h-10")}>
          {tasks.map((t) => (
            <SortableCard key={t.id} task={t} disabled={!editable} statuses={statuses} onMove={(s) => onMove(t, s)} />
          ))}
        </ul>
      </SortableContext>
      {tasks.length === 0 && !adding && (
        <p className="-mt-10 flex h-10 items-center justify-center rounded-lg border border-dashed border-line-strong text-xs text-faint">
          No tasks
        </p>
      )}
      {adding && (
        <form
          className="mt-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim()) void writes.create(projectId, { title: title.trim(), statusId: status.id });
            setTitle("");
          }}
        >
          <Input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title, then Enter"
            aria-label="New task title"
            onBlur={() => !title && setAdding(false)}
            onKeyDown={(e) => e.key === "Escape" && setAdding(false)}
          />
        </form>
      )}
    </section>
  );
}

export type Lane = "none" | "assignee" | "priority";

export function Board({
  projectId,
  statuses,
  tasks,
  editable,
  lanes,
}: {
  projectId: string;
  statuses: Status[];
  tasks: Task[];
  editable: boolean;
  lanes: Lane;
}) {
  const writes = useTaskWrites();
  const members = useMemberMap();
  const queued = useSync((s) => s.queued);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [active, setActive] = useState<Task | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  );
  // Show drafts waiting in the offline queue alongside saved tasks.
  const drafts: Task[] = queued
    .filter((q) => q.method === "POST" && q.path.endsWith(`/projects/${projectId}/tasks`))
    .map(
      (q) =>
        ({
          id: q.id,
          projectId,
          key: "Draft",
          title: String(q.body.title),
          statusId: String(q.body.statusId ?? statuses[0]?.id),
          priority: "NONE",
          assigneeIds: [],
          labelIds: [],
          position: Number.MAX_SAFE_INTEGER,
          dueDate: null,
          blocked: false,
          subtaskCount: 0,
          commentCount: 0,
          pending: true,
        }) as unknown as Task,
    );
  const all = [...tasks, ...drafts];
  const laneOf = (t: Task) =>
    lanes === "assignee" ? (t.assigneeIds[0] ?? "none") : lanes === "priority" ? t.priority : "all";
  const laneKeys = lanes === "none" ? ["all"] : [...new Set(all.map(laneOf))];
  const laneName = (k: string) =>
    lanes === "assignee" ? (members.get(k)?.name ?? "Unassigned") : PRIORITY_LABEL[k as keyof typeof PRIORITY_LABEL];

  const move = (task: Task, statusId: string, beforeId: string | null) => {
    const column = all
      .filter((t) => t.statusId === statusId && t.id !== task.id)
      .sort((a, b) => a.position - b.position);
    const index = beforeId ? column.findIndex((t) => t.id === beforeId) : column.length;
    const low = column[index - 1]?.position ?? 0;
    const high = column[index]?.position;
    void writes.move(task, statusId, beforeId, high === undefined ? low + 1024 : (low + high) / 2);
  };

  const onDragEnd = ({ active: a, over }: DragEndEvent) => {
    setActive(null);
    const task = all.find((t) => t.id === a.id);
    if (!task || !over || over.id === a.id) return;
    const overId = String(over.id);
    const target = all.find((t) => t.id === overId);
    if (!target) return move(task, overId.split("|")[0]!, null);
    const column = all.filter((t) => t.statusId === target.statusId).sort((x, y) => x.position - y.position);
    const from = column.findIndex((t) => t.id === task.id);
    const to = column.findIndex((t) => t.id === target.id);
    // Dragging downward within a column lands after the target.
    const before = from !== -1 && from < to ? (column[to + 1]?.id ?? null) : target.id;
    move(task, target.statusId, before);
  };

  return (
    <div className="flex h-full flex-col">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={(e) => setActive(all.find((t) => t.id === e.active.id) ?? null)}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActive(null)}
      >
        <div
          className={cx(
            "scroll-thin min-h-0 flex-1 scroll-pl-4 overflow-auto px-4 py-3 sm:scroll-pl-6 sm:px-6",
            !active && "max-sm:snap-x max-sm:snap-mandatory",
          )}
        >
          {laneKeys.map((lane) => (
            <div key={lane} className="mb-4">
              {lanes !== "none" && <h3 className="mb-1.5 text-[13px] font-semibold">{laneName(lane)}</h3>}
              <div className="flex min-w-max items-start gap-3 xl:min-w-0">
                {statuses.map((status) => (
                  <Column
                    key={status.id}
                    status={status}
                    lane={lane}
                    projectId={projectId}
                    statuses={statuses}
                    editable={editable}
                    collapsed={collapsed.includes(status.id)}
                    onToggle={() =>
                      setCollapsed((c) =>
                        c.includes(status.id) ? c.filter((x) => x !== status.id) : [...c, status.id],
                      )
                    }
                    tasks={all
                      .filter((t) => t.statusId === status.id && (lanes === "none" || laneOf(t) === lane))
                      .sort((a, b) => a.position - b.position)}
                    onMove={(t, s) => move(t, s, null)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
        <DragOverlay>{active && <TaskCard task={active} dragging />}</DragOverlay>
      </DndContext>
      {!editable && (
        <Button variant="ghost" disabled className="m-2">
          You have read-only access to this board
        </Button>
      )}
    </div>
  );
}
