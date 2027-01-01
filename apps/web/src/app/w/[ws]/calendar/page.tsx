"use client";
import { can } from "@collabspace/shared";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { TaskDrawer } from "@/components/task-drawer";
import { Page, Select, Skeleton } from "@/components/ui";
import { useProjects, useTasks, useWorkspace } from "@/lib/queries";

const Calendar = dynamic(() => import("@/components/calendar"), { ssr: false, loading: () => <Skeleton /> });

export default function CalendarPage() {
  return (
    <Suspense fallback={<Skeleton />}>
      <View />
    </Suspense>
  );
}
function View() {
  const tasks = useTasks();
  const projects = useProjects().data ?? [];
  const role = useWorkspace().data?.role;
  const taskId = useSearchParams().get("task");
  const [projectId, setProject] = useState("");
  return (
    <Page
      title="Calendar"
      actions={
        <Select className="w-48!" value={projectId} onChange={(e) => setProject(e.target.value)} aria-label="Project">
          <option value="">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      }
    >
      {tasks.isPending ? (
        <Skeleton />
      ) : (
        <Calendar
          tasks={(tasks.data ?? []).filter((t) => !projectId || t.projectId === projectId)}
          colors={new Map(projects.map((p) => [p.id, p.color]))}
          editable={!!role && can(role, "project:create")}
        />
      )}
      {taskId && <TaskDrawer taskId={taskId} />}
    </Page>
  );
}
