"use client";
import { canProject, PRIORITIES, PROJECT_ROLES, PROJECT_STATES, STATUS_CATEGORIES } from "@collabspace/shared";
import { ArrowDown, ArrowUp, Copy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { PRIORITY_LABEL, shortDate } from "@/lib/format";
import { useAction, useMemberMap, useMembers, useWsQuery } from "@/lib/queries";
import type { ProjectDetail } from "@/lib/types";
import { Button, ConfirmButton, Field, Input, Select } from "../ui";
import { FieldsSettings, SaveTemplate } from "./fields-settings";

type Call = { path?: string; method?: "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown };

export function ProjectSettings({ project }: { project: ProjectDetail }) {
  const router = useRouter();
  const members = useMembers().data ?? [];
  const names = useMemberMap();
  const manage = canProject(project.role, "project:update");
  const shares = useWsQuery<{ id: string; fields: string[]; expiresAt: string | null; createdAt: string }[]>(
    ["shares", project.id],
    manage ? `/projects/${project.id}/shares` : null,
  );
  const [shareUrl, setShareUrl] = useState("");
  const call = useAction(
    ({ path = "", method = "POST", body }: Call, ws) =>
      api<{ id?: string; url?: string }>(`/w/${ws}/projects/${project.id}${path}`, { method, body }),
    {
      onDone: (r) => r?.url && setShareUrl(r.url),
    },
  );
  const submit = (fn: (f: FormData) => void) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    fn(new FormData(e.currentTarget));
    e.currentTarget.reset();
  };
  if (!manage)
    return <p className="p-6 text-muted">Only project leads and workspace admins can change these settings.</p>;
  const section = "border-b border-line pb-6";

  return (
    <div className="max-w-3xl space-y-6 p-4 sm:p-6">
      <form
        key={project.version}
        className={`${section} grid gap-3 sm:grid-cols-2`}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          call.mutate(
            {
              method: "PATCH",
              body: {
                version: project.version,
                name: f.get("name"),
                description: f.get("description"),
                color: f.get("color"),
                state: f.get("state"),
                priority: f.get("priority"),
                ownerId: f.get("ownerId") || null,
                startDate: f.get("startDate") || null,
                targetDate: f.get("targetDate") || null,
                isPrivate: f.get("isPrivate") === "on",
              },
            },
            { onSuccess: () => toast.success("Project saved") },
          );
        }}
      >
        <h2 className="font-semibold sm:col-span-2">Details</h2>
        <Field label="Name">
          <Input name="name" defaultValue={project.name} required />
        </Field>
        <Field label="Colour">
          <Input type="color" name="color" defaultValue={project.color} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Description">
            <textarea name="description" className="input" rows={3} defaultValue={project.description} />
          </Field>
        </div>
        <Field label="State">
          <Select name="state" defaultValue={project.state}>
            {PROJECT_STATES.map((s) => (
              <option key={s} value={s}>
                {s.toLowerCase()}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Priority">
          <Select name="priority" defaultValue={project.priority}>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Owner">
          <Select name="ownerId" defaultValue={project.ownerId ?? ""}>
            <option value="">None</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Start">
            <Input type="date" name="startDate" defaultValue={project.startDate ?? ""} />
          </Field>
          <Field label="Target">
            <Input type="date" name="targetDate" defaultValue={project.targetDate ?? ""} />
          </Field>
        </div>
        <label className="row sm:col-span-2">
          <input type="checkbox" name="isPrivate" defaultChecked={project.isPrivate} /> Private: only listed members and
          workspace admins can see it
        </label>
        <div>
          <Button type="submit" variant="primary" busy={call.isPending}>
            Save changes
          </Button>
        </div>
      </form>

      <FieldsSettings project={project} />
      <SaveTemplate project={project} />

      <section className={section}>
        <h2 className="mb-2 font-semibold">Members</h2>
        {project.members.map((m) => (
          <div key={m.userId} className="row py-1">
            <span className="flex-1">{names.get(m.userId)?.name}</span>
            <Select
              className="w-36!"
              value={m.role}
              aria-label="Project role"
              onChange={(e) =>
                call.mutate({ path: "/members", method: "PUT", body: { userId: m.userId, role: e.target.value } })
              }
            >
              {PROJECT_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r.toLowerCase()}
                </option>
              ))}
            </Select>
            <Button variant="ghost" onClick={() => call.mutate({ path: `/members/${m.userId}`, method: "DELETE" })}>
              Remove
            </Button>
          </div>
        ))}
        <Select
          className="mt-2 w-64!"
          value=""
          aria-label="Add member"
          onChange={(e) =>
            e.target.value &&
            call.mutate({
              path: "/members",
              method: "PUT",
              body: {
                userId: e.target.value,
                role: names.get(e.target.value)?.role === "GUEST" ? "COMMENTER" : "EDITOR",
              },
            })
          }
        >
          <option value="">Add a member…</option>
          {members
            .filter((m) => !project.members.some((p) => p.userId === m.userId))
            .map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
        </Select>
      </section>

      <section className={section}>
        <h2 className="mb-2 font-semibold">Board columns</h2>
        {project.statuses.map((s, i) => (
          <div key={s.id} className="row py-1">
            <input
              type="color"
              aria-label={`Colour of ${s.name}`}
              defaultValue={s.color}
              onBlur={(e) =>
                e.target.value !== s.color &&
                call.mutate({ path: `/statuses/${s.id}`, method: "PATCH", body: { color: e.target.value } })
              }
              className="size-7 bg-transparent"
            />
            <Input
              defaultValue={s.name}
              aria-label="Column name"
              onBlur={(e) =>
                e.target.value.trim() &&
                e.target.value !== s.name &&
                call.mutate({ path: `/statuses/${s.id}`, method: "PATCH", body: { name: e.target.value } })
              }
            />
            <Select
              className="w-36!"
              value={s.category}
              aria-label="Meaning"
              onChange={(e) =>
                call.mutate({ path: `/statuses/${s.id}`, method: "PATCH", body: { category: e.target.value } })
              }
            >
              {STATUS_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c.toLowerCase().replace("_", " ")}
                </option>
              ))}
            </Select>
            <Button
              icon
              variant="ghost"
              aria-label="Move up"
              disabled={i === 0}
              onClick={() => call.mutate({ path: `/statuses/${s.id}`, method: "PATCH", body: { position: i - 1 } })}
            >
              <ArrowUp size={13} />
            </Button>
            <Button
              icon
              variant="ghost"
              aria-label="Move down"
              disabled={i === project.statuses.length - 1}
              onClick={() => call.mutate({ path: `/statuses/${s.id}`, method: "PATCH", body: { position: i + 1 } })}
            >
              <ArrowDown size={13} />
            </Button>
            <ConfirmButton
              label="Delete?"
              disabled={project.statuses.length === 1}
              onConfirm={() => call.mutate({ path: `/statuses/${s.id}`, method: "DELETE" })}
            >
              Delete
            </ConfirmButton>
          </div>
        ))}
        <form
          className="mt-2 flex gap-2"
          onSubmit={submit((f) =>
            call.mutate({ path: "/statuses", body: { name: f.get("name"), category: "IN_PROGRESS" } }),
          )}
        >
          <Input name="name" placeholder="New column" required aria-label="New column name" />
          <Button type="submit">Add column</Button>
        </form>
      </section>

      <section className={section}>
        <h2 className="mb-2 font-semibold">Milestones</h2>
        {project.milestones.map((m) => (
          <div key={m.id} className="row py-1">
            <input
              type="checkbox"
              checked={m.done}
              aria-label={`${m.name} reached`}
              onChange={() => call.mutate({ path: `/milestones/${m.id}`, method: "PATCH", body: { done: !m.done } })}
            />
            <span className="flex-1">{m.name}</span>
            <span className="text-xs text-muted">{shortDate(m.dueDate)}</span>
            <Button variant="ghost" onClick={() => call.mutate({ path: `/milestones/${m.id}`, method: "DELETE" })}>
              Remove
            </Button>
          </div>
        ))}
        <form
          className="mt-2 flex gap-2"
          onSubmit={submit((f) =>
            call.mutate({ path: "/milestones", body: { name: f.get("name"), dueDate: f.get("due") } }),
          )}
        >
          <Input name="name" placeholder="New milestone" required aria-label="Milestone name" />
          <Input type="date" name="due" required className="w-40!" aria-label="Milestone date" />
          <Button type="submit">Add</Button>
        </form>
      </section>

      <section className={section}>
        <h2 className="font-semibold">Public roadmap</h2>
        <p className="mb-2 text-xs text-muted">
          Off until you create a link. Task titles are always shown; comments, files, people and emails never are.
        </p>
        <form
          className="space-y-2"
          onSubmit={submit((f) =>
            call.mutate({
              path: "/shares",
              body: { fields: f.getAll("field"), expiresInDays: Number(f.get("days")) || null },
            }),
          )}
        >
          <div className="flex flex-wrap gap-3">
            {[
              ["status", "Column names"],
              ["priority", "Priority"],
              ["dueDate", "Due dates"],
              ["milestones", "Milestones"],
              ["description", "Project description"],
            ].map(([v, l]) => (
              <label key={v} className="row">
                <input type="checkbox" name="field" value={v} defaultChecked={v === "status"} />
                {l}
              </label>
            ))}
          </div>
          <div className="row">
            <Select name="days" className="w-44!" defaultValue="30" aria-label="Expires">
              <option value="7">Expires in 7 days</option>
              <option value="30">Expires in 30 days</option>
              <option value="365">Expires in a year</option>
              <option value="">Never expires</option>
            </Select>
            <Button type="submit">Create link</Button>
          </div>
        </form>
        {shareUrl && (
          <div className="row mt-2 rounded-md bg-ok-soft p-2">
            <code className="min-w-0 flex-1 truncate font-mono text-xs">{shareUrl}</code>
            <Button onClick={() => void navigator.clipboard.writeText(shareUrl).then(() => toast.success("Copied"))}>
              <Copy size={13} /> Copy
            </Button>
          </div>
        )}
        {shares.data?.map((s) => (
          <div key={s.id} className="row py-1 text-[13px]">
            <span className="flex-1">
              Link from {shortDate(s.createdAt)} · {s.fields.join(", ") || "titles only"} ·{" "}
              {s.expiresAt ? `expires ${shortDate(s.expiresAt)}` : "no expiry"}
            </span>
            <Button variant="danger" onClick={() => call.mutate({ path: `/shares/${s.id}`, method: "DELETE" })}>
              Revoke
            </Button>
          </div>
        ))}
      </section>

      <section className="rounded-[10px] border border-danger/40 p-4">
        <h2 className="font-semibold text-danger">Danger zone</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          <ConfirmButton label="Archive this project?" onConfirm={() => call.mutate({ path: "/archive" })}>
            {project.archivedAt ? "Unarchive" : "Archive"}
          </ConfirmButton>
        </div>
        <form
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const confirm = new FormData(e.currentTarget).get("confirm");
            call.mutate({ method: "DELETE", body: { confirm } }, { onSuccess: () => router.push("../projects") });
          }}
        >
          <Input
            name="confirm"
            placeholder={`Type “${project.name}”`}
            className="w-64!"
            aria-label="Type the project name to delete"
            required
          />
          <Button type="submit" variant="danger">
            Delete project permanently
          </Button>
        </form>
      </section>
    </div>
  );
}
