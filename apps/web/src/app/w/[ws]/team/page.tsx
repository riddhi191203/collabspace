"use client";
import { addDays, can, canManageMember, WORKSPACE_ROLES } from "@collabspace/shared";
import { Copy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Avatar, Button, ConfirmButton, cx, Field, Input, Page, Segmented, Select, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { shortDate } from "@/lib/format";
import { useAction, useMe, useMembers, useWorkspace, useWsId, useWsQuery } from "@/lib/queries";

interface Workload {
  weeks: string[];
  members: {
    userId: string;
    name: string;
    capacity: number;
    taskCount: number;
    unestimated: number;
    unscheduledHours: number;
    hours: number[];
  }[];
}

export default function TeamPage() {
  const ws = useWsId();
  const router = useRouter();
  const me = useMe();
  const role = useWorkspace().data?.role;
  const members = useMembers();
  const [tab, setTab] = useState<"members" | "workload">("members");
  const [week, setWeek] = useState("");
  const workload = useWsQuery<Workload>(
    ["tasks", "workload", week],
    tab === "workload" ? `/workload${week ? `?week=${week}` : ""}` : null,
  );
  const invites = useWsQuery<{ id: string; email: string; role: string; expiresAt: string }[]>(
    ["invites"],
    role && can(role, "members:invite") ? "/invitations" : null,
  );
  const [link, setLink] = useState("");
  const call = useAction(
    (
      { path, method = "POST", body }: { path: string; method?: "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown },
      w,
    ) => api<{ url?: string; id?: string }>(`/w/${w}${path}`, { method, body }),
    {
      onDone: (r) => r?.url && setLink(r.url),
    },
  );
  if (members.isPending || !role) return <Skeleton />;
  const inviter = can(role, "members:invite");
  const myId = me.data?.user.id;

  return (
    <Page
      title="Team"
      actions={
        <Segmented
          label="View"
          value={tab}
          options={
            [
              ["members", "Members"],
              ["workload", "Workload"],
            ] as const
          }
          onChange={setTab}
        />
      }
    >
      {tab === "members" ? (
        <div className="max-w-4xl space-y-8 p-4 sm:p-6">
          {inviter && !me.data?.user.isDemo && (
            <section>
              <h2 className="mb-2 font-semibold">Invite someone</h2>
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const f = new FormData(form);
                  call.mutate(
                    { path: "/invitations", body: { email: f.get("email"), role: f.get("role") } },
                    { onSuccess: () => form.reset() },
                  );
                }}
              >
                <div className="w-64">
                  <Field label="Email">
                    <Input type="email" name="email" required />
                  </Field>
                </div>
                <div className="w-36">
                  <Field label="Role">
                    <Select name="role" defaultValue="MEMBER">
                      {WORKSPACE_ROLES.filter((r) => r !== "OWNER" && (r !== "ADMIN" || role === "OWNER")).map((r) => (
                        <option key={r} value={r}>
                          {r.toLowerCase()}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Button type="submit" variant="primary" busy={call.isPending}>
                  Send invitation
                </Button>
              </form>
              {link && (
                <div className="row mt-3 rounded-md bg-ok-soft p-2">
                  <span className="text-xs">Invitation link (also emailed when email is set up):</span>
                  <code className="min-w-0 flex-1 truncate font-mono text-xs">{link}</code>
                  <Button onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success("Copied"))}>
                    <Copy size={13} /> Copy
                  </Button>
                </div>
              )}
              {invites.data?.map((i) => (
                <div key={i.id} className="row border-b border-line py-1.5 text-[13px]">
                  <span className="flex-1">{i.email}</span>
                  <span className="chip">{i.role.toLowerCase()}</span>
                  <span className="text-xs text-muted">expires {shortDate(i.expiresAt)}</span>
                  <Button
                    variant="ghost"
                    onClick={() => call.mutate({ path: `/invitations/${i.id}`, method: "DELETE" })}
                  >
                    Revoke
                  </Button>
                </div>
              ))}
            </section>
          )}
          <section>
            <h2 className="mb-2 font-semibold">{members.data!.length} people</h2>
            <div className="quiet rounded-lg border border-line bg-surface">
              {members.data!.map((m) => {
                const manageable = m.userId !== myId && canManageMember(role, m.role);
                return (
                  <div key={m.userId} className="row flex-wrap border-b border-line px-3 py-2.5 last:border-0">
                    <Avatar id={m.userId} name={m.name} size={30} image={m.hasAvatar} />
                    {/* The name keeps its width on a phone; the controls wrap below it. */}
                    <div className="min-w-0 flex-[1_1_180px]">
                      <p className="truncate font-medium">
                        {m.name} {m.userId === myId && <span className="text-faint">(you)</span>}
                      </p>
                      <p className="truncate text-xs text-muted">{m.email}</p>
                    </div>
                    <div className="row ml-auto">
                      {m.userId !== myId && m.role !== "GUEST" && role !== "GUEST" && (
                        <Button
                          variant="ghost"
                          onClick={() =>
                            void api<{ id: string }>(`/w/${ws}/dms`, {
                              method: "POST",
                              body: { userId: m.userId },
                            }).then((c) => router.push(`/w/${ws}/messages?channel=${c.id}`))
                          }
                        >
                          Message
                        </Button>
                      )}
                      {manageable ? (
                        <>
                          <Select
                            className="w-28! capitalize"
                            value={m.role}
                            aria-label={`Role of ${m.name}`}
                            onChange={(e) =>
                              call.mutate({
                                path: `/members/${m.userId}`,
                                method: "PATCH",
                                body: { role: e.target.value },
                              })
                            }
                          >
                            {WORKSPACE_ROLES.filter((r) => canManageMember(role, m.role, r)).map((r) => (
                              <option key={r} value={r}>
                                {r.toLowerCase()}
                              </option>
                            ))}
                          </Select>
                          <ConfirmButton
                            variant="quiet-danger"
                            label="Remove them?"
                            onConfirm={() => call.mutate({ path: `/members/${m.userId}`, method: "DELETE" })}
                          >
                            Remove
                          </ConfirmButton>
                        </>
                      ) : (
                        <span className="chip capitalize">{m.role.toLowerCase()}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : !workload.data ? (
        <Skeleton />
      ) : (
        <div className="p-4 sm:p-6">
          <div className="row mb-3">
            <Button onClick={() => setWeek(addDays(workload.data!.weeks[0]!, -7))}>Previous week</Button>
            <Button onClick={() => setWeek("")}>This week</Button>
            <Button onClick={() => setWeek(addDays(workload.data!.weeks[0]!, 7))}>Next week</Button>
          </div>
          <p className="mb-3 max-w-2xl text-xs text-muted">
            Each open task’s estimate is split between its assignees and spread over the weekdays from start to due
            date. This is a planning aid, not a measure of anyone’s output.
          </p>
          <div className="panel overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[13px]">
              <thead className="border-b border-line text-xs text-muted">
                <tr>
                  <th className="p-2 font-medium">Person</th>
                  <th className="font-medium">Capacity</th>
                  {workload.data.weeks.map((w) => (
                    <th key={w} className="font-medium">
                      Week of {shortDate(w)}
                    </th>
                  ))}
                  <th className="font-medium">Undated</th>
                  <th className="font-medium">Open</th>
                </tr>
              </thead>
              <tbody>
                {workload.data.members.map((m) => (
                  <tr key={m.userId} className="border-b border-line last:border-0">
                    <td className="p-2">
                      <span className="row">
                        <Avatar id={m.userId} name={m.name} />
                        {m.name}
                      </span>
                    </td>
                    <td>
                      {m.userId === myId || can(role, "members:manage") ? (
                        <Input
                          type="number"
                          min={0}
                          max={168}
                          className="w-16!"
                          defaultValue={m.capacity}
                          aria-label={`Weekly hours for ${m.name}`}
                          onBlur={(e) =>
                            Number(e.target.value) !== m.capacity &&
                            call.mutate({
                              path: `/workload/${m.userId}/capacity`,
                              method: "PUT",
                              body: { weeklyCapacityHours: Number(e.target.value) },
                            })
                          }
                        />
                      ) : (
                        `${m.capacity}h`
                      )}
                    </td>
                    {m.hours.map((h, i) => {
                      const ratio = m.capacity ? h / m.capacity : h ? 2 : 0;
                      return (
                        <td key={i} className="pr-2">
                          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-sunken">
                            <div
                              className={cx(
                                "h-full",
                                ratio > 1 ? "bg-danger" : ratio > 0.8 ? "bg-[#d97706]" : "bg-accent",
                              )}
                              style={{ width: `${Math.min(100, ratio * 100)}%` }}
                            />
                          </div>
                          <span className={cx("key", ratio > 1 && "text-danger! font-semibold")}>
                            {h}h{ratio > 1 ? " over" : ""}
                          </span>
                        </td>
                      );
                    })}
                    <td className="key">{m.unscheduledHours}h</td>
                    <td className="key">
                      {m.taskCount}
                      {m.unestimated ? ` (${m.unestimated} unestimated)` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Page>
  );
}
