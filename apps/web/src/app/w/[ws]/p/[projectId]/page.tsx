"use client";
import { canProject, PRIORITIES } from "@collabspace/shared";
import { Lock, Star } from "lucide-react";
import dynamic from "next/dynamic";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Board } from "@/components/project/board";
import { ProjectFiles } from "@/components/project/files";
import { TaskList } from "@/components/project/list";
import { Overview } from "@/components/project/overview";
import { ProjectSettings } from "@/components/project/settings";
import { Timeline } from "@/components/project/timeline";
import { TaskDrawer } from "@/components/task-drawer";
import { Button, cx, ErrorState, Input, Select, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { PRIORITY_LABEL } from "@/lib/format";
import { useAction, useLabels, useMembers, useProject, useProjects, useTasks } from "@/lib/queries";
import { useLive } from "@/lib/realtime";

// Heavy views load only when opened.
const Calendar = dynamic(() => import("@/components/calendar"), { ssr: false, loading: () => <Skeleton /> });
const Graph = dynamic(() => import("@/components/project/graph"), { ssr: false, loading: () => <Skeleton /> });
const Sprints = dynamic(() => import("@/components/project/sprints").then((m) => m.Sprints), {
  loading: () => <Skeleton />,
});

const VIEWS = ["board", "list", "calendar", "timeline", "graph", "sprints", "files", "overview", "settings"] as const;

export default function ProjectPage() {
  return (
    <Suspense fallback={<Skeleton />}>
      <ProjectView />
    </Suspense>
  );
}

function ProjectView() {
  const { ws, projectId } = useParams<{ ws: string; projectId: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const project = useProject(projectId);
  const tasks = useTasks(projectId);
  const summary = useProjects().data?.find((p) => p.id === projectId);
  const members = useMembers().data ?? [];
  const labels = useLabels().data ?? [];
  const viewers = useLive((s) => s.presence).filter((p) => p.projectId === projectId);
  const view = VIEWS.find((v) => v === params.get("view")) ?? "board";
  const taskId = params.get("task");
  const [filter, setFilter] = useState({ q: "", assignee: "", priority: "", label: "" });
  const favorite = useAction((on: boolean, w) =>
    api(`/w/${w}/projects/${projectId}/favorite`, { method: "PUT", body: { favorite: on } }),
  );

  if (project.isPending || tasks.isPending) return <Skeleton rows={8} />;
  if (project.error || !project.data) return <ErrorState error={project.error} retry={() => void project.refetch()} />;
  const p = project.data;
  const editable = canProject(p.role, "task:update") && !p.archivedAt;
  const q = filter.q.toLowerCase();
  const filtered = (tasks.data ?? []).filter(
    (t) =>
      (!q || t.title.toLowerCase().includes(q) || t.key.toLowerCase().includes(q)) &&
      (!filter.assignee ||
        (filter.assignee === "none" ? t.assigneeIds.length === 0 : t.assigneeIds.includes(filter.assignee))) &&
      (!filter.priority || t.priority === filter.priority) &&
      (!filter.label || t.labelIds.includes(filter.label)),
  );
  const filtering = ["board", "list", "calendar", "timeline"].includes(view);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="shrink-0 border-b border-line px-4 pt-3 sm:px-6">
        <div className="row">
          <span className="size-3 rounded-sm" style={{ background: p.color }} />
          <h1 className="truncate text-[17px] font-semibold tracking-tight">{p.name}</h1>
          <span className="key">{p.key}</span>
          {p.isPrivate && <Lock size={13} className="text-faint" aria-label="Private project" />}
          {p.archivedAt && <span className="chip">Archived</span>}
          <Button
            variant="ghost"
            icon
            aria-label={summary?.favorite ? "Remove from favourites" : "Add to favourites"}
            aria-pressed={summary?.favorite}
            onClick={() => favorite.mutate(!summary?.favorite)}
          >
            <Star size={15} className={cx(summary?.favorite && "fill-[#d97706] text-[#d97706]")} />
          </Button>
          <span className="flex-1" />
          {viewers.length > 1 && (
            <span className="text-xs text-muted" role="status">
              {viewers.length} people viewing
            </span>
          )}
        </div>
        <nav className="scroll-thin -mb-px flex gap-1 overflow-x-auto" aria-label="Project views">
          {VIEWS.map((v) => (
            <button
              key={v}
              aria-current={view === v ? "page" : undefined}
              onClick={() => router.push(`/w/${ws}/p/${projectId}?view=${v}`)}
              className={cx(
                "border-b-2 px-2.5 py-2 text-[13px] capitalize",
                view === v ? "border-accent font-semibold" : "border-transparent text-muted hover:text-ink",
              )}
            >
              {v === "graph" ? "Dependencies" : v}
            </button>
          ))}
        </nav>
      </header>
      {filtering && (
        <div className="flex shrink-0 flex-wrap gap-2 border-b border-line px-4 py-2 sm:px-6">
          <Input
            className="w-44!"
            placeholder="Filter by title or ID"
            aria-label="Filter tasks"
            value={filter.q}
            onChange={(e) => setFilter({ ...filter, q: e.target.value })}
          />
          <Select
            className="w-36!"
            aria-label="Filter by assignee"
            value={filter.assignee}
            onChange={(e) => setFilter({ ...filter, assignee: e.target.value })}
          >
            <option value="">Anyone</option>
            <option value="none">Unassigned</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </Select>
          <Select
            className="w-36!"
            aria-label="Filter by priority"
            value={filter.priority}
            onChange={(e) => setFilter({ ...filter, priority: e.target.value })}
          >
            <option value="">Any priority</option>
            {PRIORITIES.map((x) => (
              <option key={x} value={x}>
                {PRIORITY_LABEL[x]}
              </option>
            ))}
          </Select>
          <Select
            className="w-32!"
            aria-label="Filter by label"
            value={filter.label}
            onChange={(e) => setFilter({ ...filter, label: e.target.value })}
          >
            <option value="">Any label</option>
            {labels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
          {Object.values(filter).some(Boolean) && (
            <Button variant="ghost" onClick={() => setFilter({ q: "", assignee: "", priority: "", label: "" })}>
              Clear
            </Button>
          )}
        </div>
      )}
      <div className="scroll-thin min-h-0 flex-1 overflow-auto">
        {view === "board" && <Board projectId={projectId} statuses={p.statuses} tasks={filtered} editable={editable} />}
        {view === "list" && (
          <TaskList
            projectId={projectId}
            statuses={p.statuses}
            fields={p.fields ?? []}
            tasks={filtered}
            editable={editable}
          />
        )}
        {view === "calendar" && <Calendar tasks={filtered} milestones={p.milestones} editable={editable} />}
        {view === "timeline" && <Timeline projectId={projectId} tasks={filtered} milestones={p.milestones} />}
        {view === "graph" && <Graph projectId={projectId} tasks={tasks.data ?? []} />}
        {view === "sprints" && (
          <Sprints
            project={p}
            tasks={tasks.data ?? []}
            manage={canProject(p.role, "project:update")}
            editable={editable}
          />
        )}
        {view === "files" && <ProjectFiles project={p} />}
        {view === "overview" && <Overview project={p} tasks={tasks.data ?? []} />}
        {view === "settings" && <ProjectSettings project={p} />}
      </div>
      {taskId && <TaskDrawer taskId={taskId} />}
    </div>
  );
}
