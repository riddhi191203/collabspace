"use client";
import { addDays } from "@collabspace/shared";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "@/lib/api";
import { shortDate, today } from "@/lib/format";
import { useAction, useTaskWrites, useWsQuery } from "@/lib/queries";
import type { ProjectDetail, Task } from "@/lib/types";
import { useOpenTask } from "../task-drawer";
import { Button, Dialog, Empty, Field, Input, Select } from "../ui";

interface Report {
  series: { day: string; ideal: number; remaining: number | null; completed: number | null; scope: number | null }[];
  velocity: { name: string; points: number }[];
}
export const chartStyle = { fontSize: 11, fill: "var(--muted)" };
export const tooltipStyle = {
  background: "var(--surface)",
  border: "1px solid var(--line)",
  borderRadius: 8,
  fontSize: 12,
};

export function Sprints({
  project,
  tasks,
  manage,
  editable,
}: {
  project: ProjectDetail;
  tasks: Task[];
  manage: boolean;
  editable: boolean;
}) {
  const open = useOpenTask();
  const writes = useTaskWrites();
  const sprints = project.sprints;
  const active = sprints.find((s) => s.startedAt && !s.completedAt);
  const [shown, setShown] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [carry, setCarry] = useState("");
  const current = sprints.find((s) => s.id === (shown ?? active?.id ?? sprints[0]?.id));
  const report = useWsQuery<Report>(
    ["tasks", "report", current?.id],
    current ? `/projects/${project.id}/sprints/${current.id}/report` : null,
  );
  const base = `/projects/${project.id}/sprints`;
  const act = useAction(
    ({ path, body }: { path: string; body?: object }, ws) => api(`/w/${ws}${base}${path}`, { method: "POST", body }),
    { onDone: () => setCreating(false) },
  );

  const inSprint = tasks.filter((t) => t.sprintId === current?.id);
  const backlog = tasks.filter((t) => !t.sprintId && t.category !== "DONE" && t.category !== "CANCELLED");
  const points = (list: Task[]) => list.reduce((s, t) => s + (t.storyPoints ?? 0), 0);
  const planned = sprints.filter((s) => !s.completedAt);

  const row = (t: Task, move: React.ReactNode) => (
    <li key={t.id} className="row border-b border-line py-1.5 last:border-0">
      <span className="key w-16">{t.key}</span>
      <button className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => open(t.id)}>
        {t.title}
      </button>
      <span className="chip">{project.statuses.find((s) => s.id === t.statusId)?.name}</span>
      <span className="key w-10 text-right">{t.storyPoints ?? "–"} pt</span>
      {move}
    </li>
  );

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="row flex-wrap">
        {sprints.length > 0 && (
          <Select
            className="w-56!"
            value={current?.id ?? ""}
            onChange={(e) => setShown(e.target.value)}
            aria-label="Sprint"
          >
            {sprints.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} {s.completedAt ? "(completed)" : s.startedAt ? "(active)" : "(planned)"}
              </option>
            ))}
          </Select>
        )}
        {manage && <Button onClick={() => setCreating(true)}>Plan a sprint</Button>}
      </div>
      {!current ? (
        <Empty
          title="No sprints yet"
          body="Plan a sprint, pull tasks from the backlog, then start it. Charts are drawn from what actually happens."
        />
      ) : (
        <>
          <section>
            <p className="font-semibold">{current.goal || "No sprint goal"}</p>
            <p className="text-xs text-muted">
              {shortDate(current.startDate)} – {shortDate(current.endDate)} · {points(inSprint)} points planned
              {current.capacityPoints !== null && ` of ${current.capacityPoints} capacity`}
              {current.completedPoints !== null && ` · ${current.completedPoints} points completed`}
            </p>
            {current.capacityPoints !== null && points(inSprint) > current.capacityPoints && (
              <p className="text-xs text-warn">This sprint is over capacity.</p>
            )}
            {manage && !current.completedAt && (
              <div className="row mt-2 flex-wrap">
                {!current.startedAt ? (
                  <Button
                    variant="primary"
                    onClick={() => act.mutate({ path: `/${current.id}/start` })}
                    disabled={!!active}
                  >
                    Start sprint
                  </Button>
                ) : (
                  <>
                    <Select
                      className="w-52!"
                      value={carry}
                      onChange={(e) => setCarry(e.target.value)}
                      aria-label="Carry unfinished work to"
                    >
                      <option value="">Unfinished work → backlog</option>
                      {planned
                        .filter((s) => s.id !== current.id)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            Unfinished work → {s.name}
                          </option>
                        ))}
                    </Select>
                    <Button
                      onClick={() =>
                        act.mutate({ path: `/${current.id}/complete`, body: { carryOverTo: carry || null } })
                      }
                    >
                      Complete sprint
                    </Button>
                  </>
                )}
              </div>
            )}
          </section>

          {current.startedAt && report.data && (
            <div className="grid gap-4 xl:grid-cols-3">
              <figure className="panel p-3">
                <figcaption className="mb-2 text-[13px] font-semibold">
                  Burndown <span className="font-normal text-muted">points left each day</span>
                </figcaption>
                <ResponsiveContainer width="100%" height={200}>
                  <LineChart data={report.data.series}>
                    <CartesianGrid stroke="var(--line)" vertical={false} />
                    <XAxis dataKey="day" tickFormatter={shortDate} tick={chartStyle} />
                    <YAxis tick={chartStyle} width={28} />
                    <Tooltip contentStyle={tooltipStyle} labelFormatter={(d) => shortDate(String(d))} />
                    <Line
                      isAnimationActive={false}
                      dataKey="ideal"
                      name="Ideal"
                      stroke="var(--faint)"
                      strokeDasharray="4 4"
                      dot={false}
                    />
                    <Line
                      isAnimationActive={false}
                      dataKey="remaining"
                      name="Remaining"
                      stroke="var(--accent)"
                      strokeWidth={2}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </figure>
              <figure className="panel p-3">
                <figcaption className="mb-2 text-[13px] font-semibold">
                  Burnup <span className="font-normal text-muted">done against scope</span>
                </figcaption>
                <ResponsiveContainer width="100%" height={200}>
                  <LineChart data={report.data.series}>
                    <CartesianGrid stroke="var(--line)" vertical={false} />
                    <XAxis dataKey="day" tickFormatter={shortDate} tick={chartStyle} />
                    <YAxis tick={chartStyle} width={28} />
                    <Tooltip contentStyle={tooltipStyle} labelFormatter={(d) => shortDate(String(d))} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line isAnimationActive={false} dataKey="scope" name="Scope" stroke="var(--warn)" dot={false} />
                    <Line
                      isAnimationActive={false}
                      dataKey="completed"
                      name="Completed"
                      stroke="var(--ok)"
                      strokeWidth={2}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </figure>
              <figure className="panel p-3">
                <figcaption className="mb-2 text-[13px] font-semibold">
                  Velocity <span className="font-normal text-muted">completed points per sprint</span>
                </figcaption>
                {report.data.velocity.length === 0 ? (
                  <p className="py-10 text-muted">Appears after the first sprint is completed.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={report.data.velocity}>
                      <XAxis dataKey="name" tick={chartStyle} />
                      <YAxis tick={chartStyle} width={28} />
                      <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--sunken)" }} />
                      <Bar
                        isAnimationActive={false}
                        dataKey="points"
                        name="Points"
                        fill="var(--accent)"
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </figure>
            </div>
          )}

          <div className="grid gap-6 xl:grid-cols-2">
            <section>
              <h3 className="mb-1 font-semibold">
                In this sprint <span className="key">{inSprint.length}</span>
              </h3>
              <ul>
                {inSprint.map((t) =>
                  row(
                    t,
                    editable && !current.completedAt && (
                      <Button variant="ghost" onClick={() => void writes.update(t, { sprintId: null })}>
                        Remove
                      </Button>
                    ),
                  ),
                )}
              </ul>
              {inSprint.length === 0 && (
                <p className="text-muted">
                  {current.completedAt
                    ? "Unfinished work moved on when this sprint closed."
                    : "Add tasks from the backlog."}
                </p>
              )}
            </section>
            <section>
              <h3 className="mb-1 font-semibold">
                Backlog <span className="key">{backlog.length}</span>
              </h3>
              <ul>
                {backlog.slice(0, 50).map((t) =>
                  row(
                    t,
                    editable && !current.completedAt && (
                      <Button variant="ghost" onClick={() => void writes.update(t, { sprintId: current.id })}>
                        Add
                      </Button>
                    ),
                  ),
                )}
              </ul>
            </section>
          </div>
        </>
      )}
      <Dialog open={creating} onClose={() => setCreating(false)} title="Plan a sprint">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            act.mutate({
              path: "",
              body: {
                name: f.get("name"),
                goal: f.get("goal"),
                startDate: f.get("start"),
                endDate: f.get("end"),
                capacityPoints: f.get("capacity") ? Number(f.get("capacity")) : null,
              },
            });
          }}
        >
          <Field label="Name">
            <Input name="name" required defaultValue={`Sprint ${sprints.length + 1}`} />
          </Field>
          <Field label="Goal">
            <Input name="goal" placeholder="What this sprint should achieve" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Starts">
              <Input type="date" name="start" required defaultValue={today()} />
            </Field>
            <Field label="Ends">
              <Input type="date" name="end" required defaultValue={addDays(today(), 13)} />
            </Field>
          </div>
          <Field label="Capacity in points (optional)">
            <Input type="number" name="capacity" min={0} />
          </Field>
          <Button type="submit" variant="primary" busy={act.isPending}>
            Create sprint
          </Button>
        </form>
      </Dialog>
    </div>
  );
}
