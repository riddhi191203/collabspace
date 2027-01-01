"use client";
import { can } from "@collabspace/shared";
import { KanbanSquare, Lock, Plus, Star } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ProjectForm } from "@/components/project-form";
import { Button, Dialog, Dot, Empty, Page, Skeleton } from "@/components/ui";
import { shortDate } from "@/lib/format";
import { useProjects, useWorkspace, useWsId } from "@/lib/queries";

export default function ProjectsPage() {
  return (
    <Suspense fallback={<Skeleton />}>
      <Projects />
    </Suspense>
  );
}

function Projects() {
  const ws = useWsId();
  const router = useRouter();
  const params = useSearchParams();
  const projects = useProjects();
  const role = useWorkspace().data?.role;
  const [creating, setCreating] = useState(false);
  const [archived, setArchived] = useState(false);
  useEffect(() => setCreating(params.get("new") === "1"), [params]);
  const allowed = !!role && can(role, "project:create");
  const list = (projects.data ?? []).filter((p) => p.archived === archived);
  if (projects.isPending) return <Skeleton />;
  return (
    <Page
      title="Projects"
      actions={
        <>
          <Button variant="ghost" aria-pressed={archived} onClick={() => setArchived(!archived)}>
            {archived ? "Show active" : "Show archived"}
          </Button>
          {allowed && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus size={14} /> New project
            </Button>
          )}
        </>
      }
    >
      {list.length === 0 ? (
        <Empty
          icon={<KanbanSquare size={18} />}
          title={archived ? "Nothing archived" : "No projects yet"}
          body={
            allowed
              ? "A project holds tasks, a workflow and a team. Start from a template and change anything later."
              : "Projects shared with you will appear here."
          }
          action={
            allowed &&
            !archived && (
              <Button variant="primary" onClick={() => setCreating(true)}>
                Create a project
              </Button>
            )
          }
        />
      ) : (
        <div className="sm:p-6">
          <table className="w-full table-fixed border-b border-line bg-surface text-left sm:border-separate sm:border-spacing-0 sm:overflow-hidden sm:rounded-lg sm:border sm:[&_td]:border-t sm:[&_td]:border-line">
            <thead className="text-xs text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Project</th>
                <th className="w-24 font-medium max-md:hidden">State</th>
                <th className="w-28 font-medium sm:w-52">Progress</th>
                <th className="w-24 font-medium max-sm:hidden">Target</th>
                <th className="w-24 font-medium max-lg:hidden">Your role</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr
                  key={p.id}
                  onClick={() => router.push(`/w/${ws}/p/${p.id}`)}
                  className="cursor-pointer hover:bg-sunken/60 max-sm:border-t max-sm:border-line"
                >
                  <td className="px-4 py-3">
                    <Link href={`/w/${ws}/p/${p.id}`} onClick={(e) => e.stopPropagation()} className="row">
                      <Dot color={p.color} />
                      <span className="truncate font-semibold">{p.name}</span>
                      <span className="key max-sm:hidden">{p.key}</span>
                      {p.isPrivate && <Lock size={12} className="text-faint" aria-label="Private" />}
                      {p.favorite && (
                        <Star size={12} className="fill-[#d97706] text-[#d97706]" aria-label="Favourite" />
                      )}
                    </Link>
                    {p.description && <p className="truncate pl-4.5 text-xs text-muted">{p.description}</p>}
                  </td>
                  <td className="text-[13px] text-muted capitalize max-md:hidden">{p.state.toLowerCase()}</td>
                  <td className="pr-4">
                    {p.taskCount ? (
                      <div className="row">
                        <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-sunken">
                          <span
                            className="block h-full"
                            style={{ width: `${(p.doneCount / p.taskCount) * 100}%`, background: p.color }}
                          />
                        </span>
                        <span className="key w-9 shrink-0 text-right">
                          {p.doneCount}/{p.taskCount}
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs text-faint">No tasks yet</span>
                    )}
                  </td>
                  <td className="text-[13px] text-muted max-sm:hidden">
                    {p.targetDate ? shortDate(p.targetDate) : "Not set"}
                  </td>
                  <td className="text-[13px] text-muted capitalize max-lg:hidden">{p.role.toLowerCase()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={creating} onClose={() => setCreating(false)} title="New project">
        <ProjectForm ws={ws} onCreated={(id) => router.push(`/w/${ws}/p/${id}`)} />
      </Dialog>
    </Page>
  );
}
