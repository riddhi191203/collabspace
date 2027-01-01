"use client";
import { can, type NotificationPrefs } from "@collabspace/shared";
import { Copy } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ConnectedAccounts, PushSettings } from "@/components/account-extras";
import { applyTheme, type Theme } from "@/components/theme";
import { Avatar, Button, ConfirmButton, cx, Field, Input, Page, Select, Skeleton } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { ago, bytes } from "@/lib/format";
import { clearOffline } from "@/lib/offline";
import { useAction, useMe, useMembers, useProjects, useWorkspace, useWsId, useWsQuery } from "@/lib/queries";

export default function SettingsPage() {
  return (
    <Suspense fallback={<Skeleton />}>
      <Settings />
    </Suspense>
  );
}

function Settings() {
  const params = useSearchParams();
  const router = useRouter();
  const ws = useWsId();
  const role = useWorkspace().data?.role;
  if (!role) return <Skeleton />;
  const tabs = [
    ["workspace", "Workspace", true],
    ["account", "Account", true],
    ["notifications", "Notifications", true],
    ["integrations", "GitHub", can(role, "integration:manage")],
    ["audit", "Security log", can(role, "audit:view")],
  ] as const;
  const tab = params.get("tab") ?? "workspace";
  return (
    <Page title="Settings">
      <div className="flex flex-col gap-6 p-4 sm:p-6 md:flex-row">
        <nav className="flex shrink-0 gap-1 overflow-x-auto md:w-44 md:flex-col" aria-label="Settings sections">
          {tabs
            .filter((t) => t[2])
            .map(([id, label]) => (
              <button
                key={id}
                aria-current={tab === id ? "page" : undefined}
                onClick={() => router.replace(`/w/${ws}/settings?tab=${id}`)}
                className={cx(
                  "rounded-md px-2.5 py-1.5 text-left text-[13px] whitespace-nowrap",
                  tab === id ? "bg-accent-soft font-semibold text-accent" : "text-muted hover:bg-sunken",
                )}
              >
                {label}
              </button>
            ))}
        </nav>
        <div className="max-w-2xl min-w-0 flex-1 space-y-8">
          {tab === "workspace" && <WorkspaceSettings />}
          {tab === "account" && <AccountSettings />}
          {tab === "notifications" && <NotificationSettings />}
          {tab === "integrations" && can(role, "integration:manage") && <GithubSettings />}
          {tab === "audit" && can(role, "audit:view") && <AuditLog />}
        </div>
      </div>
    </Page>
  );
}

function WorkspaceSettings() {
  const ws = useWsId();
  const workspace = useWorkspace().data!;
  const members = useMembers().data ?? [];
  const client = useQueryClient();
  const me = useMe();
  const call = useAction(
    ({ path, method = "POST", body }: { path: string; method?: "POST" | "PATCH" | "DELETE"; body?: unknown }, w) =>
      api(`/w/${w}${path}`, { method, body }),
    {
      onDone: () => void client.invalidateQueries({ queryKey: ["me"] }),
    },
  );
  const staff = can(workspace.role, "workspace:update");
  const owner = workspace.role === "OWNER";
  const used = workspace.storage.used / workspace.storage.quota;
  return (
    <>
      <form
        key={workspace.name}
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          call.mutate(
            {
              path: "/settings",
              method: "PATCH",
              body: { name: f.get("name"), accent: f.get("accent"), weeklyCapacityHours: Number(f.get("hours")) },
            },
            { onSuccess: () => toast.success("Saved") },
          );
        }}
      >
        <h2 className="font-semibold">General</h2>
        <Field label="Workspace name">
          <Input name="name" defaultValue={workspace.name} disabled={!staff} required />
        </Field>
        <div className="flex gap-3">
          <Field label="Brand colour">
            <Input type="color" name="accent" defaultValue={workspace.accent} disabled={!staff} className="w-20!" />
          </Field>
          <Field label="Default weekly hours">
            <Input
              type="number"
              name="hours"
              min={1}
              max={168}
              defaultValue={workspace.weeklyCapacityHours}
              disabled={!staff}
              className="w-28!"
            />
          </Field>
        </div>
        {staff && (
          <Button type="submit" variant="primary">
            Save changes
          </Button>
        )}
      </form>
      <section>
        <h2 className="font-semibold">Storage</h2>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken">
          <div
            className={cx("h-full", used > 0.85 ? "bg-danger" : "bg-accent")}
            style={{ width: `${Math.min(100, used * 100)}%` }}
          />
        </div>
        <p className="mt-1 text-xs text-muted">
          {bytes(workspace.storage.used)} of {bytes(workspace.storage.quota)} used by attachments
        </p>
      </section>
      {!me.data?.user.isDemo && (
        <section className="space-y-3 rounded-[10px] border border-danger/40 p-4">
          <h2 className="font-semibold text-danger">Danger zone</h2>
          {!owner && (
            <ConfirmButton
              label="Leave this workspace?"
              onConfirm={() =>
                void api(`/w/${ws}/members/${me.data!.user.id}`, { method: "DELETE" })
                  .then(() => window.location.assign("/app"))
                  .catch((e) => toast.error(errorText(e)))
              }
            >
              Leave workspace
            </ConfirmButton>
          )}
          {owner && (
            <>
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  call.mutate(
                    { path: "/transfer", body: { userId: f.get("userId"), password: f.get("password") } },
                    { onSuccess: () => toast.success("Ownership transferred") },
                  );
                }}
              >
                <div className="w-48">
                  <Field label="Transfer ownership to">
                    <Select name="userId" required>
                      {members
                        .filter((m) => m.role !== "OWNER" && m.role !== "GUEST")
                        .map((m) => (
                          <option key={m.userId} value={m.userId}>
                            {m.name}
                          </option>
                        ))}
                    </Select>
                  </Field>
                </div>
                <div className="w-48">
                  <Field label="Your password">
                    <Input type="password" name="password" required autoComplete="current-password" />
                  </Field>
                </div>
                <Button type="submit" variant="danger">
                  Transfer
                </Button>
              </form>
              <ConfirmButton label="Confirm?" onConfirm={() => call.mutate({ path: "/settings/archive" })}>
                {workspace.archived ? "Unarchive workspace" : "Archive workspace (read-only)"}
              </ConfirmButton>
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const confirm = new FormData(e.currentTarget).get("confirm");
                  void api(`/w/${ws}/settings`, { method: "DELETE", body: { confirm } })
                    .then(() => window.location.assign("/app"))
                    .catch((err) => toast.error(errorText(err)));
                }}
              >
                <Input
                  name="confirm"
                  className="w-64!"
                  placeholder={`Type “${workspace.name}”`}
                  aria-label="Type the workspace name to delete"
                  required
                />
                <Button type="submit" variant="danger">
                  Delete workspace
                </Button>
              </form>
            </>
          )}
        </section>
      )}
    </>
  );
}

function AccountSettings() {
  const me = useMe();
  const client = useQueryClient();
  const sessions = useQuery({
    queryKey: ["sessions"],
    queryFn: () => api<{ id: string; userAgent: string; lastSeenAt: string; current: boolean }[]>("/auth/sessions"),
  });
  const run = async (fn: () => Promise<unknown>, message: string) => {
    try {
      await fn();
      toast.success(message);
      await client.invalidateQueries({ queryKey: ["me"] });
      await client.invalidateQueries({ queryKey: ["sessions"] });
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  const signedOut = () => clearOffline().finally(() => window.location.assign("/login"));
  const user = me.data!.user;
  return (
    <>
      <section className="space-y-3">
        <h2 className="font-semibold">Profile</h2>
        <div className="row">
          <Avatar id={user.id} name={user.name} size={52} image={user.hasAvatar} />
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            aria-label="Profile picture"
            className="text-xs"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const form = new FormData();
              form.append("file", file);
              void run(() => api("/auth/avatar", { method: "POST", body: form }), "Picture updated");
            }}
          />
        </div>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const name = new FormData(e.currentTarget).get("name");
            void run(() => api("/auth/profile", { method: "PATCH", body: { name } }), "Saved");
          }}
        >
          <div className="w-64">
            <Field label="Name">
              <Input name="name" defaultValue={user.name} required />
            </Field>
          </div>
          <Button type="submit">Save</Button>
        </form>
        <Field label="Theme">
          <Select
            className="w-40!"
            defaultValue={user.theme}
            onChange={(e) => {
              applyTheme(e.target.value as Theme);
              void run(() => api("/auth/profile", { method: "PATCH", body: { theme: e.target.value } }), "Theme saved");
            }}
          >
            <option value="system">Match device</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </Select>
        </Field>
      </section>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          void run(
            () =>
              api("/auth/password", {
                method: "POST",
                body: { currentPassword: f.get("current"), newPassword: f.get("next") },
              }).then(() => form.reset()),
            "Password changed. Other devices were signed out.",
          );
        }}
      >
        <h2 className="font-semibold">Password</h2>
        <p className="text-xs text-muted">
          Joined with GitHub or Google and never chose a password?{" "}
          <a className="text-accent underline" href="/forgot-password">
            Email yourself a link to set one
          </a>
          .
        </p>
        <Field label="Current password">
          <Input type="password" name="current" autoComplete="current-password" required className="max-w-64" />
        </Field>
        <Field label="New password" hint="10+ characters with upper and lower case and a number">
          <Input type="password" name="next" autoComplete="new-password" required minLength={10} className="max-w-64" />
        </Field>
        <Button type="submit">Change password</Button>
      </form>
      <ConnectedAccounts />
      <PushSettings />
      <section>
        <h2 className="mb-1 font-semibold">Signed-in devices</h2>
        {sessions.data?.map((s) => (
          <div key={s.id} className="row border-b border-line py-1.5 text-[13px]">
            <span className="min-w-0 flex-1 truncate">{s.userAgent || "Unknown device"}</span>
            <span className="text-xs text-muted">{s.current ? "This device" : ago(s.lastSeenAt)}</span>
            {!s.current && (
              <Button
                variant="ghost"
                onClick={() =>
                  void run(() => api(`/auth/sessions/${s.id}`, { method: "DELETE" }), "Signed out that device")
                }
              >
                Sign out
              </Button>
            )}
          </div>
        ))}
        <Button className="mt-2" onClick={() => void api("/auth/logout-all", { method: "POST" }).then(signedOut)}>
          Sign out everywhere
        </Button>
      </section>
      <form
        className="space-y-2 rounded-[10px] border border-danger/40 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          const password = new FormData(e.currentTarget).get("password");
          void api("/auth/account", { method: "DELETE", body: { password } })
            .then(signedOut)
            .catch((err) => toast.error(errorText(err)));
        }}
      >
        <h2 className="font-semibold text-danger">Delete account</h2>
        <p className="text-xs text-muted">
          Transfer or delete workspaces you own first. Your comments remain, without your name.
        </p>
        <div className="row">
          <Input
            type="password"
            name="password"
            placeholder="Your password"
            aria-label="Password"
            required
            className="max-w-64"
          />
          <Button type="submit" variant="danger">
            Delete my account
          </Button>
        </div>
      </form>
    </>
  );
}

const PREFS: [keyof NotificationPrefs, string][] = [
  ["assignment", "Someone assigns me work or adds me to a project"],
  ["mention", "Someone mentions or messages me"],
  ["comment", "Comments on tasks I follow"],
  ["status", "Status, blocker and automation changes"],
  ["deadline", "Due and overdue reminders"],
  ["email", "Also send these by email"],
];
function NotificationSettings() {
  const prefs = useWsQuery<NotificationPrefs>(["prefs"], "/preferences");
  const save = useAction((next: NotificationPrefs, ws) => api(`/w/${ws}/preferences`, { method: "PUT", body: next }));
  if (!prefs.data) return <Skeleton rows={4} />;
  return (
    <section>
      <h2 className="mb-2 font-semibold">Notifications in this workspace</h2>
      {PREFS.map(([key, label]) => (
        <label key={key} className="row border-b border-line py-2">
          <input
            type="checkbox"
            checked={prefs.data[key]}
            onChange={(e) => save.mutate({ ...prefs.data, [key]: e.target.checked })}
          />
          {label}
        </label>
      ))}
    </section>
  );
}

function GithubSettings() {
  const projects = useProjects().data ?? [];
  const rows = useWsQuery<
    { id: string; repo: string; projectId: string; closeOnMerge: boolean; webhookPath: string }[]
  >(["integrations"], "/integrations");
  const [created, setCreated] = useState<{ secret: string; webhookPath: string } | null>(null);
  const add = useAction(
    (body: object, ws) =>
      api<{ secret: string; webhookPath: string }>(`/w/${ws}/integrations`, { method: "POST", body }),
    { onDone: setCreated },
  );
  const remove = useAction((id: string, ws) => api(`/w/${ws}/integrations/${id}`, { method: "DELETE" }));
  const origin = process.env.NEXT_PUBLIC_REALTIME_URL;
  const copy = (v: string) => void navigator.clipboard.writeText(v).then(() => toast.success("Copied"));
  return (
    <>
      <section>
        <h2 className="font-semibold">Link a GitHub repository</h2>
        <p className="mb-3 text-xs text-muted">
          Works through webhooks only, so CollabSpace never gets access to your code. Mention a task ID such as ENG-12
          in a pull request, branch, issue or commit and it appears on the task.
        </p>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            add.mutate({ repo: f.get("repo"), projectId: f.get("projectId"), closeOnMerge: f.get("close") === "on" });
          }}
        >
          <div className="flex flex-wrap gap-3">
            <Field label="Repository">
              <Input name="repo" placeholder="owner/name" required className="w-60!" />
            </Field>
            <Field label="Project">
              <Select name="projectId" className="w-48!">
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <label className="row">
            <input type="checkbox" name="close" /> Move linked tasks to Done when a pull request is merged
          </label>
          <Button type="submit" variant="primary" disabled={!projects.length}>
            Link repository
          </Button>
        </form>
        {created && (
          <div className="mt-3 space-y-1 rounded-md bg-ok-soft p-3 text-xs">
            <p className="font-semibold">
              In GitHub: Settings → Webhooks → Add webhook. Content type application/json. The secret is shown only now.
            </p>
            {[
              ["Payload URL", `${origin}${created.webhookPath}`],
              ["Secret", created.secret],
            ].map(([label, value]) => (
              <div key={label} className="row">
                <span className="w-20">{label}</span>
                <code className="min-w-0 flex-1 truncate font-mono">{value}</code>
                <Button icon aria-label={`Copy ${label}`} onClick={() => copy(value!)}>
                  <Copy size={12} />
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
      <section>
        {rows.data?.map((r) => (
          <div key={r.id} className="row border-b border-line py-2">
            <span className="flex-1 font-mono text-xs">{r.repo}</span>
            <span className="text-xs text-muted">
              {projects.find((p) => p.id === r.projectId)?.name}
              {r.closeOnMerge && " · closes on merge"}
            </span>
            <ConfirmButton label="Unlink?" onConfirm={() => remove.mutate(r.id)}>
              Unlink
            </ConfirmButton>
          </div>
        ))}
      </section>
    </>
  );
}

function AuditLog() {
  const rows = useWsQuery<{ id: string; actorId: string | null; action: string; createdAt: string; ip: string }[]>(
    ["audit"],
    "/audit",
  );
  const members = useMembers().data ?? [];
  return (
    <section>
      <h2 className="mb-2 font-semibold">Security log</h2>
      <table className="w-full text-left text-xs">
        <tbody>
          {rows.data?.map((r) => (
            <tr key={r.id} className="border-b border-line">
              <td className="py-1.5 pr-3 text-muted">{new Date(r.createdAt).toLocaleString()}</td>
              <td className="pr-3">{members.find((m) => m.userId === r.actorId)?.name ?? "System"}</td>
              <td className="font-mono">{r.action}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.data?.length === 0 && <p className="text-muted">No security events yet.</p>}
    </section>
  );
}
