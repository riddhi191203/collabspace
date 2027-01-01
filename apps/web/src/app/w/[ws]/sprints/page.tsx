"use client";
import Link from "next/link";
import { Empty, Page, Skeleton, Dot } from "@/components/ui";
import { shortDate } from "@/lib/format";
import { useProject, useProjects, useWsId } from "@/lib/queries";
import type { Project } from "@/lib/types";

export default function SprintsPage() {
  const projects = useProjects();
  const live = (projects.data ?? []).filter((p) => !p.archived);
  return (
    <Page title="Sprints" sub="Current and past sprints across your projects">
      {projects.isPending ? (
        <Skeleton />
      ) : live.length === 0 ? (
        <Empty title="No projects" body="Sprints belong to projects. Create a project to plan one." />
      ) : (
        <div className="max-w-4xl space-y-6 p-4 sm:p-6">
          {live.map((p) => (
            <ProjectSprints key={p.id} project={p} />
          ))}
        </div>
      )}
    </Page>
  );
}

function ProjectSprints({ project }: { project: Project }) {
  const ws = useWsId();
  const detail = useProject(project.id).data;
  return (
    <section>
      <h2 className="row mb-1 font-semibold">
        <Dot color={project.color} />
        <Link href={`/w/${ws}/p/${project.id}?view=sprints`} className="hover:underline">
          {project.name}
        </Link>
      </h2>
      {detail && detail.sprints.length === 0 && <p className="text-muted">No sprints planned.</p>}
      {detail?.sprints.slice(0, 6).map((s) => (
        <div key={s.id} className="row border-b border-line py-1.5 text-[13px]">
          <span className="w-32 font-medium">{s.name}</span>
          <span className="flex-1 truncate text-muted">{s.goal}</span>
          <span className="text-xs text-muted">
            {shortDate(s.startDate)} – {shortDate(s.endDate)}
          </span>
          <span className="chip w-24 justify-center">
            {s.completedAt ? `${s.completedPoints} pt done` : s.startedAt ? "Active" : "Planned"}
          </span>
        </div>
      ))}
    </section>
  );
}
