"use client";
import { can } from "@collabspace/shared";
import { Lock, Plus, Star } from "lucide-react";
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
        <div className="overflow-x-auto px-2 sm:px-6">
          <table className="w-full min-w-[620px] text-left">
            <thead className="border-b border-line text-xs text-muted">
              <tr>
                <th className="py-2 font-medium">Project</th>
                <th className="font-medium">State</th>
                <th className="w-52 font-medium">Progress</th>
                <th className="font-medium">Target</th>
                <th className="font-medium">Your role</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id} className="border-b border-line hover:bg-sunken/60">
                  <td className="py-3">
                    <Link href={`/w/${ws}/p/${p.id}`} className="row">
                      <Dot color={p.color} />
                      <span className="font-semibold">{p.name}</span>
                      <span className="key">{p.key}</span>
                      {p.isPrivate && <Lock size={12} className="text-faint" aria-label="Private" />}
                      {p.favorite && (
                        <Star size={12} className="fill-[#d97706] text-[#d97706]" aria-label="Favourite" />
                      )}
                    </Link>
                    {p.description && <p className="max-w-md truncate pl-4.5 text-xs text-muted">{p.description}</p>}
                  </td>
                  <td className="text-[13px] capitalize">{p.state.toLowerCase()}</td>
                  <td>
                    <div className="row">
                      <span className="h-1.5 w-32 overflow-hidden rounded-full bg-sunken">
                        <span
                          className="block h-full"
                          style={{
                            width: `${p.taskCount ? (p.doneCount / p.taskCount) * 100 : 0}%`,
                            background: p.color,
                          }}
                        />
                      </span>
                      <span className="key">
                        {p.doneCount}/{p.taskCount}
                      </span>
                    </div>
                  </td>
                  <td className="text-[13px] text-muted">{p.targetDate ? shortDate(p.targetDate) : "Not set"}</td>
                  <td className="text-[13px] text-muted capitalize">{p.role.toLowerCase()}</td>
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
