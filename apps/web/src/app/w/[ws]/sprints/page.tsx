"use client";
import Link from "next/link";
import { cx, Empty, Page, Skeleton, Dot } from "@/components/ui";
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
  const none = !!detail && detail.sprints.length === 0;
  return (
    <section>
      <h2 className="row mb-1.5 font-semibold">
        <Dot color={project.color} />
        <Link href={`/w/${ws}/p/${project.id}?view=sprints`} className="hover:underline">
          {project.name}
        </Link>
        {none && <span className="text-[13px] font-normal text-faint">No sprints yet</span>}
      </h2>
      {!none && (
        <div className="overflow-hidden rounded-lg border border-line bg-surface empty:hidden">
          {detail?.sprints.slice(0, 6).map((s) => (
            <div
              key={s.id}
              className="flex flex-wrap items-center gap-x-3 border-b border-line px-3 py-2 text-[13px] last:border-0"
            >
              <span className="w-24 font-medium">{s.name}</span>
              <span className="min-w-0 flex-1 truncate text-muted max-sm:order-last max-sm:basis-full">{s.goal}</span>
              <span className="text-xs text-muted max-sm:ml-auto">
                {shortDate(s.startDate)} – {shortDate(s.endDate)}
              </span>
              <span
                className={cx(
                  "chip w-24 justify-center",
                  !s.completedAt && s.startedAt && "border-transparent! bg-accent-soft text-accent!",
                )}
              >
                {s.completedAt ? `${s.completedPoints} pt done` : s.startedAt ? "Active" : "Planned"}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
