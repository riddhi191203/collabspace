"use client";
import { can } from "@collabspace/shared";
import { ChevronRight, FileText, Plus } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Button, cx, Empty, Input, Menu, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { useAction, useProjects, useWorkspace, useWsId, useWsQuery } from "@/lib/queries";
import type { DocSummary } from "@/lib/types";

const DocumentEditor = dynamic(() => import("@/components/document-editor"), {
  ssr: false,
  loading: () => <Skeleton />,
});

export default function DocumentsPage() {
  const ws = useWsId();
  const id = (useParams().id as string[] | undefined)?.[0];
  const router = useRouter();
  const docs = useWsQuery<DocSummary[]>(["documents"], "/documents", { offline: true });
  const projects = useProjects().data ?? [];
  const role = useWorkspace().data?.role;
  const [filter, setFilter] = useState("");
  const [closed, setClosed] = useState<string[]>([]);
  const create = useAction(
    (v: { template: string; projectId?: string | null; parentId?: string }, w) =>
      api<{ id: string }>(`/w/${w}/documents`, {
        method: "POST",
        body: {
          template: v.template,
          projectId: v.projectId ?? null,
          parentId: v.parentId ?? null,
          title: v.template === "meeting" ? "Meeting notes" : v.template === "spec" ? "Product spec" : "Untitled",
        },
      }).then((r) => ({ ...r, template: v.template })),
    { onDone: (r) => router.push(`/w/${ws}/documents/${r.id}?template=${r.template}`) },
  );
  const writable = !!role && can(role, "document:create");
  const all = docs.data ?? [];
  const matches = all.filter((d) => d.title.toLowerCase().includes(filter.toLowerCase()));

  const tree = (list: DocSummary[], parent: string | null, depth: number): React.ReactNode =>
    list
      .filter((d) => d.parentId === parent)
      .map((d) => {
        const children = list.some((c) => c.parentId === d.id);
        const open = !closed.includes(d.id);
        return (
          <li key={d.id}>
            <div
              className={cx(
                "group row rounded-md pr-1",
                "min-h-7 pointer-coarse:min-h-10",
                d.id === id ? "bg-sunken font-medium" : "hover:bg-sunken/70",
              )}
              style={{ paddingLeft: depth * 12 + 4 }}
            >
              <button
                aria-label={open ? "Collapse" : "Expand"}
                className={cx("w-4", !children && "invisible")}
                onClick={() => setClosed((c) => (open ? [...c, d.id] : c.filter((x) => x !== d.id)))}
              >
                <ChevronRight size={12} className={cx("transition-transform", open && "rotate-90")} />
              </button>
              <Link href={`/w/${ws}/documents/${d.id}`} className="row min-w-0 flex-1 py-1 text-[13px]">
                <FileText size={13} className="shrink-0" /> <span className="truncate">{d.title}</span>
              </Link>
              {writable && (
                <button
                  aria-label={`Add page inside ${d.title}`}
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 pointer-coarse:opacity-100"
                  onClick={() => create.mutate({ template: "blank", parentId: d.id })}
                >
                  <Plus size={13} />
                </button>
              )}
            </div>
            {open && <ul>{tree(list, d.id, depth + 1)}</ul>}
          </li>
        );
      });

  const group = (label: string, list: DocSummary[]) =>
    list.length > 0 && (
      <div key={label} className="mb-3">
        <p className="mb-1 px-2 text-xs font-medium text-faint">{label}</p>
        {filter ? (
          <ul>
            {list.map((d) => (
              <li key={d.id}>
                <Link
                  className="block truncate rounded-md px-2 py-1 text-[13px] hover:bg-sunken"
                  href={`/w/${ws}/documents/${d.id}`}
                >
                  {d.title}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <ul>{tree(list, null, 0)}</ul>
        )}
      </div>
    );

  return (
    <div className="flex h-full min-h-0">
      <aside
        className={cx(
          "scroll-thin w-full shrink-0 overflow-y-auto border-r border-line bg-surface p-2 sm:w-64",
          id && "max-sm:hidden",
        )}
        aria-label="Document tree"
      >
        <div className="row mb-2">
          <Input
            placeholder="Find a document"
            aria-label="Find a document"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          {writable && (
            <Menu
              trigger={
                <button className="btn btn-primary btn-icon" aria-label="New document">
                  <Plus size={15} />
                </button>
              }
              items={[
                { label: "Blank document", onSelect: () => create.mutate({ template: "blank" }) },
                { label: "Meeting notes", onSelect: () => create.mutate({ template: "meeting" }) },
                { label: "Product spec", onSelect: () => create.mutate({ template: "spec" }) },
                ...projects
                  .filter((p) => !p.archived)
                  .map((p) => ({
                    label: `Blank, in ${p.name}`,
                    onSelect: () => create.mutate({ template: "blank", projectId: p.id }),
                  })),
              ]}
            />
          )}
        </div>
        {docs.isPending && <Skeleton rows={4} />}
        {group(
          "Favourites",
          matches.filter((d) => d.favorite).map((d) => ({ ...d, parentId: null })),
        )}
        {group(
          "Workspace",
          matches.filter((d) => !d.projectId),
        )}
        {projects.map((p) =>
          group(
            p.name,
            matches.filter((d) => d.projectId === p.id),
          ),
        )}
        {docs.data && all.length === 0 && <p className="px-2 text-muted">No documents yet.</p>}
      </aside>
      <div className={cx("min-w-0 flex-1", !id && "max-sm:hidden")}>
        {id ? (
          <DocumentEditor key={id} id={id} />
        ) : (
          <Empty
            icon={<FileText size={18} />}
            title="Write together"
            body="Pick a document, or create one. Everyone editing sees each other’s cursor as they type."
            action={
              writable && (
                <>
                  <Button variant="primary" onClick={() => create.mutate({ template: "blank" })}>
                    <Plus size={14} /> Blank document
                  </Button>
                  <Button onClick={() => create.mutate({ template: "meeting" })}>Meeting notes</Button>
                  <Button onClick={() => create.mutate({ template: "spec" })}>Product spec</Button>
                </>
              )
            }
          />
        )}
      </div>
    </div>
  );
}
