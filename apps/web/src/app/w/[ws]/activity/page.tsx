"use client";
import Link from "next/link";
import { useState } from "react";
import { Avatar, Empty, Page, Select, Skeleton } from "@/components/ui";
import { ago, describeActivity, fieldName } from "@/lib/format";
import { useMemberMap, useProjects, useWsId, useWsQuery } from "@/lib/queries";
import type { Activity } from "@/lib/types";

export default function ActivityPage() {
  const ws = useWsId();
  const [projectId, setProject] = useState("");
  const projects = useProjects().data ?? [];
  const members = useMemberMap();
  const activity = useWsQuery<Activity[]>(
    ["activity", projectId],
    `/activity${projectId ? `?projectId=${projectId}` : ""}`,
  );
  return (
    <Page
      title="Activity"
      actions={
        <Select className="w-48!" value={projectId} onChange={(e) => setProject(e.target.value)} aria-label="Project">
          <option value="">Everything</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      }
    >
      {activity.isPending ? (
        <Skeleton />
      ) : !activity.data?.length ? (
        <Empty title="No activity yet" body="Changes your team makes are recorded here." />
      ) : (
        <ol className="max-w-3xl px-4 py-2 sm:px-6">
          {activity.data.map((a) => {
            const name = a.actorId ? (members.get(a.actorId)?.name ?? "Former member") : "Automation";
            return (
              <li key={a.id} className="flex gap-3 border-b border-line py-2.5">
                <Avatar id={a.actorId ?? "system"} name={name} />
                <div className="min-w-0">
                  <p>
                    <b>{name}</b>{" "}
                    {a.taskId && a.projectId ? (
                      <Link className="hover:underline" href={`/w/${ws}/p/${a.projectId}?task=${a.taskId}`}>
                        {describeActivity(a)}
                      </Link>
                    ) : (
                      describeActivity(a)
                    )}
                  </p>
                  {a.detail.changes &&
                    Object.entries(a.detail.changes)
                      .filter(([k]) => ["priority", "dueDate", "state", "title", "name"].includes(k))
                      .map(([k, [from, to]]) => (
                        <p key={k} className="text-xs text-muted">
                          {fieldName(k)}: {String(from ?? "none")} → {String(to ?? "none")}
                        </p>
                      ))}
                  <p className="text-xs text-faint">{ago(a.createdAt)}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Page>
  );
}
