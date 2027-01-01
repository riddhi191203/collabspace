"use client";
import { addDays, PRIORITIES } from "@collabspace/shared";
import { Download } from "lucide-react";
import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { chartStyle, tooltipStyle } from "@/components/project/sprints";
import { Button, Empty, ErrorState, Input, Page, Select, Skeleton } from "@/components/ui";
import { downloadFile, PRIORITY_LABEL, shortDate, today, toCsv } from "@/lib/format";
import { useMembers, useProjects, useWsQuery } from "@/lib/queries";

interface Data {
  totals: {
    open: number;
    completed: number;
    completedInRange: number;
    overdue: number;
    inProgress: number;
    estimatedHours: number;
    loggedHours: number;
    cycleDays: number | null;
    leadDays: number | null;
  };
  byStatus: Record<string, number>;
  byPriority: Record<string, number>;
  trend: { day: string; created: number; completed: number; done: number; active: number; waiting: number }[];
  rows: Record<string, unknown>[];
}
const STATUS = { BACKLOG: "Backlog", TODO: "To do", IN_PROGRESS: "In progress", DONE: "Done" };

export default function AnalyticsPage() {
  const [filter, setFilter] = useState({ projectId: "", userId: "", from: addDays(today(), -29), to: today() });
  const projects = useProjects().data ?? [];
  const members = useMembers().data ?? [];
  const search = new URLSearchParams(Object.entries(filter).filter(([, v]) => v));
  const data = useWsQuery<Data>(["analytics", filter], `/analytics?${search}`);
  const t = data.data?.totals;
  const figure = (title: string, note: string, chart: React.ReactElement) => (
    <figure className="panel p-4" role="group" aria-label={`${title}. ${note}`}>
      <figcaption className="mb-3">
        <span className="font-semibold">{title}</span> <span className="text-xs text-muted">{note}</span>
      </figcaption>
      <ResponsiveContainer width="100%" height={220}>
        {chart}
      </ResponsiveContainer>
    </figure>
  );
  const axis = (
    <>
      <CartesianGrid stroke="var(--line)" vertical={false} />
      <XAxis dataKey="day" tickFormatter={shortDate} tick={chartStyle} />
      <YAxis tick={chartStyle} width={28} allowDecimals={false} />
      <Tooltip contentStyle={tooltipStyle} labelFormatter={(d) => shortDate(String(d))} />
      <Legend wrapperStyle={{ fontSize: 11 }} />
    </>
  );

  return (
    <Page
      title="Analytics"
      actions={
        <Button
          disabled={!data.data?.rows.length}
          onClick={() => downloadFile("completed-tasks.csv", toCsv(data.data!.rows), "text/csv")}
        >
          <Download size={13} /> Export CSV
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-2 border-b border-line bg-surface px-4 py-2 sm:flex sm:flex-wrap sm:px-6">
        <Select
          className="sm:w-48!"
          aria-label="Project"
          value={filter.projectId}
          onChange={(e) => setFilter({ ...filter, projectId: e.target.value })}
        >
          <option value="">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <Select
          className="sm:w-44!"
          aria-label="Assignee"
          value={filter.userId}
          onChange={(e) => setFilter({ ...filter, userId: e.target.value })}
        >
          <option value="">Everyone</option>
          {members.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.name}
            </option>
          ))}
        </Select>
        <Input
          type="date"
          className="sm:w-40!"
          aria-label="From"
          value={filter.from}
          max={filter.to}
          onChange={(e) => e.target.value && setFilter({ ...filter, from: e.target.value })}
        />
        <Input
          type="date"
          className="sm:w-40!"
          aria-label="To"
          value={filter.to}
          min={filter.from}
          onChange={(e) => e.target.value && setFilter({ ...filter, to: e.target.value })}
        />
      </div>
      {data.isPending ? (
        <Skeleton />
      ) : !data.data || !t ? (
        <ErrorState error={data.error} />
      ) : t.open + t.completed === 0 ? (
        <Empty
          title="No data for this selection"
          body="Charts are calculated from your tasks. Create and complete some, then come back."
        />
      ) : (
        <div className="space-y-5 p-4 sm:p-6">
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4 2xl:grid-cols-7">
            {[
              ["Finished in range", t.completedInRange],
              ["Open", t.open],
              ["In progress", t.inProgress],
              ["Overdue", t.overdue],
              ["Median cycle time", t.cycleDays === null ? "No data" : `${t.cycleDays.toFixed(1)} d`],
              ["Median lead time", t.leadDays === null ? "No data" : `${t.leadDays.toFixed(1)} d`],
              ["Logged / estimated", `${t.loggedHours}h / ${t.estimatedHours}h`],
            ].map(([label, value]) => (
              <div key={label as string} className="bg-surface px-4 py-3 last:max-2xl:col-span-2">
                <dt className="text-xs text-muted">{label}</dt>
                <dd className="font-display text-2xl font-bold tracking-tight">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="grid gap-4 xl:grid-cols-2">
            {figure(
              "Created and completed",
              "tasks per day",
              <BarChart data={data.data.trend}>
                {axis}
                <Bar isAnimationActive={false} dataKey="created" name="Created" fill="var(--faint)" fillOpacity={0.6} />
                <Bar isAnimationActive={false} dataKey="completed" name="Completed" fill="var(--accent)" />
              </BarChart>,
            )}
            {figure(
              "Cumulative flow",
              "where all tasks stood at the end of each day",
              <AreaChart data={data.data.trend}>
                {axis}
                <Area
                  isAnimationActive={false}
                  dataKey="done"
                  name="Done"
                  stackId="1"
                  stroke="var(--ok)"
                  fill="var(--ok)"
                  fillOpacity={0.55}
                />
                <Area
                  isAnimationActive={false}
                  dataKey="active"
                  name="In progress"
                  stackId="1"
                  stroke="#d97706"
                  fill="#d97706"
                  fillOpacity={0.55}
                />
                <Area
                  isAnimationActive={false}
                  dataKey="waiting"
                  name="Not started"
                  stackId="1"
                  stroke="var(--faint)"
                  fill="var(--faint)"
                  fillOpacity={0.35}
                />
              </AreaChart>,
            )}
            {figure(
              "Status",
              "current distribution",
              <BarChart
                data={Object.entries(STATUS).map(([k, name]) => ({ name, tasks: data.data!.byStatus[k] ?? 0 }))}
              >
                <XAxis dataKey="name" tick={chartStyle} />
                <YAxis tick={chartStyle} width={28} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--sunken)" }} />
                <Bar
                  isAnimationActive={false}
                  dataKey="tasks"
                  name="Tasks"
                  fill="var(--accent)"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>,
            )}
            {figure(
              "Priority",
              "current distribution",
              <BarChart
                data={PRIORITIES.map((p) => ({ name: PRIORITY_LABEL[p], tasks: data.data!.byPriority[p] ?? 0 }))}
              >
                <XAxis dataKey="name" tick={chartStyle} />
                <YAxis tick={chartStyle} width={28} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--sunken)" }} />
                <Bar
                  isAnimationActive={false}
                  dataKey="tasks"
                  name="Tasks"
                  fill="var(--accent)"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>,
            )}
          </div>
        </div>
      )}
    </Page>
  );
}
