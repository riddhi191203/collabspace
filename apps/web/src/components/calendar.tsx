"use client";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import FullCalendar from "@fullcalendar/react";
import timeGridPlugin from "@fullcalendar/timegrid";
import { addDays } from "@collabspace/shared";
import { useTaskWrites } from "@/lib/queries";
import type { Milestone, Task } from "@/lib/types";
import { useOpenTask } from "./task-drawer";

/** A wash of the project colour with a solid edge, so the title stays readable in either theme. */
const tint = (color: string) => ({
  backgroundColor: `color-mix(in srgb, ${color} 18%, var(--surface))`,
  borderColor: color,
});

/** FullCalendar's end date is exclusive; task due dates are inclusive. */
export default function Calendar({
  tasks,
  milestones = [],
  colors,
  editable,
}: {
  tasks: Task[];
  milestones?: Milestone[];
  colors?: Map<string, string>;
  editable: boolean;
}) {
  const open = useOpenTask();
  const writes = useTaskWrites();
  const events = [
    ...tasks
      .filter((t) => t.dueDate)
      .map((t) => ({
        id: t.id,
        title: `${t.key} ${t.title}`,
        start: t.startDate ?? t.dueDate!,
        end: addDays(t.dueDate!, 1),
        allDay: true,
        ...tint(t.category === "DONE" ? "var(--faint)" : (colors?.get(t.projectId) ?? "var(--accent)")),
      })),
    ...milestones.map((m) => ({
      id: `m:${m.id}`,
      title: `◆ ${m.name}`,
      start: m.dueDate,
      allDay: true,
      editable: false,
      ...tint("#a8326e"),
    })),
  ];
  return (
    <div className="p-3 sm:px-6">
      <FullCalendar
        plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
        initialView="dayGridMonth"
        headerToolbar={{ left: "prev,next today", center: "title", right: "dayGridMonth,dayGridWeek" }}
        events={events}
        editable={editable}
        height="auto"
        firstDay={1}
        // Words rather than icon glyphs, which screen readers cannot name.
        buttonIcons={false}
        buttonText={{ prev: "Previous", next: "Next", today: "Today", month: "Month", week: "Week" }}
        dayMaxEvents={4}
        eventClick={(info) => !info.event.id.startsWith("m:") && open(info.event.id)}
        eventDrop={(info) => {
          const task = tasks.find((t) => t.id === info.event.id);
          if (!task || !info.delta) return info.revert();
          const shift = info.delta.days + info.delta.months * 30;
          void writes
            .update(task, {
              dueDate: addDays(task.dueDate!, shift),
              ...(task.startDate ? { startDate: addDays(task.startDate, shift) } : {}),
            })
            .then((ok) => !ok && info.revert());
        }}
        eventResize={(info) => {
          const task = tasks.find((t) => t.id === info.event.id);
          const end = info.event.endStr;
          if (task && end)
            void writes.update(task, {
              startDate: info.event.startStr.slice(0, 10),
              dueDate: addDays(end.slice(0, 10), -1),
            });
        }}
      />
    </div>
  );
}
