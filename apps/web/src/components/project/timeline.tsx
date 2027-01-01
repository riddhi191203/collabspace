"use client";
import { addDays, dayRange, daysBetween } from "@collabspace/shared";
import { useState } from "react";
import { shortDate, today } from "@/lib/format";
import { useWsQuery } from "@/lib/queries";
import type { Milestone, Task } from "@/lib/types";
import { useOpenTask } from "../task-drawer";
import { cx, Empty, Segmented } from "../ui";

export interface Schedule {
  edges: { from: string; to: string }[];
  conflicts: { from: string; to: string }[];
  length: number;
  critical: string[];
}
const ZOOM = { Day: 30, Week: 12, Month: 4 } as const;
const ROW = 36;

export function Timeline({
  projectId,
  tasks,
  milestones,
}: {
  projectId: string;
  tasks: Task[];
  milestones: Milestone[];
}) {
  const open = useOpenTask();
  const schedule = useWsQuery<Schedule>(["schedule", projectId], `/projects/${projectId}/schedule`).data;
  const [zoom, setZoom] = useState<keyof typeof ZOOM>("Week");
  const px = ZOOM[zoom];

  const dated = tasks
    .filter((t) => t.startDate || t.dueDate)
    .map((t) => ({ task: t, start: t.startDate ?? t.dueDate!, end: t.dueDate ?? t.startDate! }))
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  if (!dated.length)
    return (
      <Empty
        title="Nothing to schedule yet"
        body="Give tasks a start or due date and they appear here, with their dependencies."
      />
    );

  const all = [...dated.flatMap((d) => [d.start, d.end]), ...milestones.map((m) => m.dueDate), today()].sort();
  const from = addDays(all[0]!, -5);
  const days = dayRange(from, addDays(all.at(-1)!, 14));
  const x = (day: string) => daysBetween(from, day) * px;
  const index = new Map(dated.map((d, i) => [d.task.id, i]));
  const critical = new Set(schedule?.critical ?? []);
  const conflicted = new Set(schedule?.conflicts.map((c) => `${c.from}>${c.to}`));
  const width = days.length * px;
  const height = dated.length * ROW + (milestones.length ? 22 : 0);

  return (
    <div className="p-3 sm:px-6">
      <div className="row mb-2 flex-wrap text-xs text-muted">
        <Segmented
          label="Zoom"
          value={zoom}
          options={(Object.keys(ZOOM) as (keyof typeof ZOOM)[]).map((z) => [z, z] as const)}
          onChange={setZoom}
        />
        <span className="flex-1" />
        <span className="row">
          <span className="h-2.5 w-4 rounded-sm bg-danger" /> Critical path
        </span>
        <span className="row">
          <span className="h-0.5 w-4 bg-warn" /> Scheduling conflict
        </span>
        {!!schedule?.length && <span>Estimated length {schedule.length} days (an estimate, not a deadline)</span>}
      </div>
      <div className="scroll-thin flex overflow-auto border-y border-line bg-surface max-sm:-mx-3 sm:rounded-lg sm:border-x">
        <div className="sticky left-0 z-10 w-36 shrink-0 border-r border-line bg-surface sm:w-64">
          <div className="h-9 border-b border-line" />
          {dated.map(({ task }) => (
            <button
              key={task.id}
              style={{ height: ROW }}
              className="row w-full border-b border-line/60 px-3 text-left hover:bg-sunken"
              onClick={() => open(task.id)}
            >
              <span className="key shrink-0 max-sm:hidden">{task.key}</span>
              <span className="truncate text-[13px]">{task.title}</span>
            </button>
          ))}
        </div>
        <div style={{ width }} className="shrink-0">
          <div className="relative h-9 border-b border-line text-[11px] text-faint">
            {days
              .filter((d) => (zoom === "Month" ? d.endsWith("-01") : new Date(d).getUTCDay() === 1))
              .map((d) => (
                <span
                  key={d}
                  className="absolute top-2 border-l border-line pl-1 whitespace-nowrap"
                  style={{ left: x(d) }}
                >
                  {shortDate(d)}
                </span>
              ))}
          </div>
          <div className="relative" style={{ height }}>
            {/* Row rules and weekends, so a bar can be followed to its date. */}
            {dated.map(({ task }, i) => (
              <div
                key={task.id}
                className="absolute inset-x-0 border-b border-line/60"
                style={{ top: i * ROW, height: ROW }}
              />
            ))}
            {zoom !== "Month" &&
              days
                .filter((d) => new Date(d).getUTCDay() === 6)
                .map((d) => (
                  <div key={d} className="absolute inset-y-0 bg-sunken/60" style={{ left: x(d), width: px * 2 }} />
                ))}
            <div className="absolute inset-y-0 w-px bg-accent" style={{ left: x(today()) }} title="Today" />
            {milestones.map((m) => (
              <div
                key={m.id}
                className="absolute inset-y-0 border-l border-dashed border-[#a8326e]"
                style={{ left: x(m.dueDate) + px }}
              >
                <span className="absolute bottom-0 left-1 text-[11px] whitespace-nowrap text-[#a8326e]">
                  ◆ {m.name}
                </span>
              </div>
            ))}
            <svg className="pointer-events-none absolute inset-0" width={width} height={height} aria-hidden>
              {schedule?.edges.map(({ from: a, to: b }) => {
                const i = index.get(a),
                  j = index.get(b);
                if (i === undefined || j === undefined) return null;
                const x1 = x(dated[i]!.end) + px,
                  y1 = i * ROW + ROW / 2;
                const x2 = x(dated[j]!.start),
                  y2 = j * ROW + ROW / 2;
                const color = conflicted.has(`${a}>${b}`)
                  ? "var(--warn)"
                  : critical.has(a) && critical.has(b)
                    ? "var(--danger)"
                    : "var(--line-strong)";
                return (
                  <path
                    key={a + b}
                    d={`M${x1} ${y1}h8V${j > i ? y2 - ROW / 2 : y2 + ROW / 2}H${x2 - 8}V${y2}H${x2}`}
                    fill="none"
                    stroke={color}
                    strokeWidth={1.5}
                  />
                );
              })}
            </svg>
            {dated.map(({ task, start, end }, i) => (
              <button
                key={task.id}
                onClick={() => open(task.id)}
                aria-label={`${task.key} ${task.title}, ${shortDate(start)} to ${shortDate(end)}${critical.has(task.id) ? ", on critical path" : ""}`}
                title={`${task.title}: ${shortDate(start)} – ${shortDate(end)}`}
                className={cx(
                  "absolute h-4 rounded transition-[filter] hover:brightness-110",
                  critical.has(task.id) ? "bg-danger" : task.category === "DONE" ? "bg-faint" : "bg-accent",
                )}
                style={{ left: x(start), top: i * ROW + 10, width: Math.max(px, (daysBetween(start, end) + 1) * px) }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
