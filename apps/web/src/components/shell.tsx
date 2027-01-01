"use client";
import { Command } from "cmdk";
import {
  Activity,
  BarChart3,
  Bell,
  CalendarDays,
  ChevronsUpDown,
  CircleCheck,
  FileText,
  Home,
  Inbox,
  KanbanSquare,
  LogOut,
  Menu as MenuIcon,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  SunMoon,
  Timer,
  Users,
  Workflow,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import * as D from "radix-ui";
import { toast } from "sonner";
import { api, ApiError, errorText } from "@/lib/api";
import { clearOffline, discardQueued, syncQueue, useSync } from "@/lib/offline";
import { useConflict, useMe, useProjects, useWsQuery } from "@/lib/queries";
import { useLive, useRealtime } from "@/lib/realtime";
import type { Notice, Task } from "@/lib/types";
import { toggleTheme } from "./theme";
import { TaskConflict } from "./task-conflict";
import { Avatar, Button, cx, Dialog, Dot, ErrorState, Menu, Skeleton } from "./ui";

// Yours, then the work, then running the workspace.
const NAV = [
  [
    "",
    [
      ["", "Home", Home],
      ["my-tasks", "My tasks", CircleCheck],
      ["inbox", "Inbox", Inbox],
    ],
  ],
  [
    "Work",
    [
      ["projects", "Projects", KanbanSquare],
      ["documents", "Documents", FileText],
      ["messages", "Messages", MessageSquare],
      ["calendar", "Calendar", CalendarDays],
      ["sprints", "Sprints", Timer],
    ],
  ],
  [
    "Manage",
    [
      ["team", "Team", Users],
      ["automations", "Automations", Workflow],
      ["analytics", "Analytics", BarChart3],
      ["activity", "Activity", Activity],
      ["settings", "Settings", Settings],
    ],
  ],
] as const;

export function Shell({ ws, children }: { ws: string; children: ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [palette, setPalette] = useState(false);
  useRealtime(ws);

  useEffect(() => {
    setCollapsed(localStorage.getItem("sidebar") === "collapsed");
    localStorage.setItem("lastWorkspace", ws);
  }, [ws]);
  useEffect(() => setMobile(false), [path]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) {
      void clearOffline().finally(() => router.replace("/login"));
    }
  }, [me.error, router]);

  if (me.isPending) return <Skeleton rows={8} />;
  if (me.error || !me.data) return <ErrorState error={me.error} retry={() => void me.refetch()} />;
  const workspace = me.data.workspaces.find((w) => w.id === ws);
  if (!workspace)
    return (
      <div className="p-8">
        <p className="mb-3">That workspace is not available to you.</p>
        <Link className="btn" href="/app">
          Go to your workspaces
        </Link>
      </div>
    );

  const toggle = () => {
    localStorage.setItem("sidebar", collapsed ? "open" : "collapsed");
    setCollapsed(!collapsed);
  };
  const sidebar = <Sidebar ws={ws} collapsed={collapsed && !mobile} />;

  return (
    <div className="flex h-dvh overflow-hidden">
      <a href="#main" className="btn sr-only focus:not-sr-only focus:absolute focus:z-50">
        Skip to content
      </a>
      <aside
        className={cx(
          "hidden shrink-0 border-r border-line bg-surface transition-[width] duration-150 md:block",
          collapsed ? "w-14" : "w-56",
        )}
      >
        {sidebar}
      </aside>
      <D.Dialog.Root open={mobile} onOpenChange={setMobile}>
        <D.Dialog.Portal>
          <D.Dialog.Overlay className="fixed inset-0 z-40 bg-black/30" />
          <D.Dialog.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 left-0 z-40 w-64 border-r border-line bg-surface"
          >
            <D.Dialog.Title className="sr-only">Navigation</D.Dialog.Title>
            {sidebar}
          </D.Dialog.Content>
        </D.Dialog.Portal>
      </D.Dialog.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-line bg-surface px-2 sm:gap-2 sm:px-3">
          <Button
            variant="ghost"
            icon
            className="md:hidden!"
            onClick={() => setMobile(true)}
            aria-label="Open navigation"
          >
            <MenuIcon size={18} />
          </Button>
          <Button
            variant="ghost"
            icon
            className="text-muted max-md:hidden!"
            onClick={toggle}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </Button>
          <button
            onClick={() => setPalette(true)}
            className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md bg-sunken px-2.5 text-left text-[13px] text-muted hover:text-ink sm:max-w-80 pointer-coarse:h-10"
          >
            <Search size={14} className="shrink-0" />
            <span className="flex-1 truncate">
              <span className="max-sm:hidden">Search or run a command</span>
              <span className="sm:hidden">Search</span>
            </span>
            <kbd className="key rounded border border-line bg-surface px-1 max-md:hidden">Ctrl K</kbd>
          </button>
          <div className="flex-1 max-sm:hidden" />
          {me.data.user.isDemo && (
            <span
              className="shrink-0 rounded-full bg-warn-soft px-2 py-0.5 text-[11px] font-medium text-warn"
              title="Demo workspace: sample data. Email, uploads and invitations are switched off."
            >
              Demo<span className="max-sm:hidden"> data</span>
              <span className="sr-only">: email, uploads and invitations are switched off</span>
            </span>
          )}
          <SyncStatus ws={ws} />
          <Presence />
          <InboxBell ws={ws} />
          <Menu
            trigger={
              <button aria-label="Account menu" className="shrink-0 rounded-full">
                <Avatar id={me.data.user.id} name={me.data.user.name} size={28} image={me.data.user.hasAvatar} />
              </button>
            }
            header={
              <>
                <p className="text-[13px] font-semibold">{me.data.user.name}</p>
                <p className="max-w-56 truncate text-xs text-muted">{me.data.user.email}</p>
              </>
            }
            items={[
              {
                label: "Account settings",
                icon: <Settings size={14} />,
                onSelect: () => router.push(`/w/${ws}/settings?tab=account`),
              },
              { label: "Toggle theme", icon: <SunMoon size={14} />, onSelect: toggleTheme },
              {
                label: "Sign out",
                icon: <LogOut size={14} />,
                onSelect: () =>
                  void api("/auth/logout", { method: "POST" })
                    .then(clearOffline)
                    .finally(() => window.location.assign("/login")),
              },
            ]}
          />
        </div>
        {workspace.archived && (
          <div className="border-b border-line bg-warn-soft px-4 py-1.5 text-xs text-warn">
            This workspace is archived and read-only.
          </div>
        )}
        <main id="main" className="min-h-0 flex-1">
          {children}
        </main>
      </div>
      {palette && <Palette ws={ws} onClose={() => setPalette(false)} />}
      <TaskConflict />
    </div>
  );
}

function Sidebar({ ws, collapsed }: { ws: string; collapsed: boolean }) {
  const me = useMe();
  const path = usePathname();
  const router = useRouter();
  const projects = useProjects();
  const unread = useWsQuery<{ unread: number }>(["notifications"], "/notifications").data?.unread ?? 0;
  const item = "flex h-8 shrink-0 items-center gap-2.5 rounded-md px-2 text-[13px] pointer-coarse:h-10";
  const workspace = me.data!.workspaces.find((w) => w.id === ws)!;
  const guest = workspace.role === "GUEST";
  const staff = workspace.role === "OWNER" || workspace.role === "ADMIN";
  const hidden = new Set([
    ...(guest ? ["team", "analytics", "activity", "calendar", "sprints"] : []),
    ...(staff ? [] : ["automations"]),
  ]);
  const pinned = (projects.data ?? []).filter((p) => p.favorite && !p.archived);

  return (
    <nav aria-label="Workspace" className="scroll-thin flex h-full flex-col overflow-y-auto p-2">
      <Menu
        align="start"
        trigger={
          <button className="mb-2 flex items-center gap-2 rounded-md p-1.5 hover:bg-sunken">
            <span className="sr-only">Switch workspace: </span>
            {collapsed && <span className="sr-only">{workspace.name}</span>}
            <span
              aria-hidden
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-xs font-bold text-white"
              style={{ background: workspace.accent }}
            >
              {workspace.name[0]?.toUpperCase()}
            </span>
            {!collapsed && (
              <>
                <span className="flex-1 truncate text-left font-semibold">{workspace.name}</span>
                <ChevronsUpDown size={14} className="text-faint" />
              </>
            )}
          </button>
        }
        items={[
          ...me.data!.workspaces.map((w) => ({
            label: w.name,
            checked: w.id === ws,
            onSelect: () => router.push(`/w/${w.id}`),
          })),
          { label: "New workspace…", onSelect: () => router.push("/onboarding?new=1") },
        ]}
      />
      {NAV.map(([group, entries]) => (
        <div key={group} className={cx("flex flex-col gap-px", group && "mt-3")}>
          {group &&
            (collapsed ? (
              <hr className="mx-1.5 mb-2 border-line" />
            ) : (
              <p className="px-2 pb-1 text-xs font-medium text-faint">{group}</p>
            ))}
          {entries
            .filter(([slug]) => !hidden.has(slug))
            .map(([slug, label, Icon]) => {
              const href = slug ? `/w/${ws}/${slug}` : `/w/${ws}`;
              const active = slug
                ? path.startsWith(href) || (slug === "projects" && path.startsWith(`/w/${ws}/p/`))
                : path === href;
              return (
                <Link
                  key={label}
                  href={href}
                  title={collapsed ? label : undefined}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    item,
                    active ? "bg-sunken font-semibold text-ink" : "text-muted hover:bg-sunken/70 hover:text-ink",
                    collapsed && "justify-center",
                  )}
                >
                  <Icon size={16} className={cx("shrink-0", active && "text-accent")} />
                  {collapsed ? <span className="sr-only">{label}</span> : <span className="flex-1">{label}</span>}
                  {slug === "inbox" && unread > 0 && !collapsed && (
                    <span className="rounded-full bg-accent-soft px-1.5 text-[11px] font-semibold text-accent">
                      {unread}
                    </span>
                  )}
                </Link>
              );
            })}
        </div>
      ))}
      {!collapsed && pinned.length > 0 && (
        <div className="mt-3 flex flex-col gap-px">
          <p className="px-2 pb-1 text-xs font-medium text-faint">Favourites</p>
          {pinned.map((p) => (
            <Link
              key={p.id}
              href={`/w/${ws}/p/${p.id}`}
              aria-current={path === `/w/${ws}/p/${p.id}` ? "page" : undefined}
              className={cx(item, "text-muted hover:bg-sunken/70 hover:text-ink")}
            >
              <span className="flex w-4 justify-center">
                <Dot color={p.color} />
              </span>
              <span className="truncate">{p.name}</span>
            </Link>
          ))}
        </div>
      )}
    </nav>
  );
}

function InboxBell({ ws }: { ws: string }) {
  const inbox = useWsQuery<{ unread: number; items: Notice[] }>(["notifications"], "/notifications");
  const unread = inbox.data?.unread ?? 0;
  return (
    <Link href={`/w/${ws}/inbox`} className="btn btn-ghost btn-icon relative" aria-label={`Inbox, ${unread} unread`}>
      <Bell size={16} />
      {unread > 0 && (
        <span className="absolute top-0.5 right-0.5 min-w-4 rounded-full bg-accent px-1 text-center text-[10px] leading-4 font-bold text-accent-ink">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}

function Presence() {
  const presence = useLive((s) => s.presence);
  const me = useMe();
  const others = presence.filter((p) => p.id !== me.data?.user.id);
  if (!others.length) return null;
  return (
    <div className="hidden -space-x-1.5 sm:flex" role="group" aria-label={`${others.length} teammates online`}>
      {others.slice(0, 5).map((p) => (
        <span key={p.id} className="anim-pop rounded-full ring-2 ring-surface">
          <Avatar id={p.id} name={`${p.name} is online`} size={24} />
        </span>
      ))}
    </div>
  );
}

function SyncStatus({ ws }: { ws: string }) {
  const status = useLive((s) => s.status);
  const { queued, syncing, refresh } = useSync();
  const [open, setOpen] = useState(false);
  useEffect(() => void refresh(), [refresh]);
  const failed = queued.filter((q) => q.error);
  const review = async (q: (typeof queued)[number]) => {
    const taskId = q.path.split("/").pop()!;
    try {
      const current = await api<Task>(`/w/${q.workspaceId}/tasks/${taskId}`);
      setOpen(false);
      useConflict.getState().set({ taskId, mine: q.body, current, queueId: q.id });
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  const label = failed.length
    ? `${failed.length} ${failed.length > 1 ? "changes need" : "change needs"} attention`
    : syncing
      ? "Syncing…"
      : queued.length
        ? `${queued.length} not yet saved to the server`
        : status === "live"
          ? "Live"
          : status === "offline"
            ? "Offline"
            : "Connecting…";
  const color = failed.length ? "var(--danger)" : queued.length || status !== "live" ? "#d97706" : "#15803d";
  return (
    <>
      <button className="btn btn-ghost" onClick={() => setOpen(true)} aria-live="polite">
        <Dot color={color} className="size-2!" />
        <span className={cx("text-xs text-muted", !queued.length && "max-sm:sr-only")}>{label}</span>
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Connection and sync">
        <p className="mb-3 text-muted">
          {status === "live"
            ? "Connected. Changes from teammates appear as they happen."
            : "Not connected. Updates will catch up automatically."}
        </p>
        {queued.length === 0 ? (
          <p className="text-muted">Everything on this device has been saved to the server.</p>
        ) : (
          <ul className="space-y-2">
            {queued.map((q) => (
              <li key={q.id} className="panel flex items-start justify-between gap-3 p-3">
                <div>
                  <p className="font-medium">{q.label}</p>
                  <p className={cx("text-xs", q.error ? "text-danger" : "text-muted")}>
                    {q.error ?? "Waiting to send"}
                  </p>
                  {q.error && q.workspaceId === ws && (
                    <p className="mt-1 text-xs text-muted">
                      Your version:{" "}
                      {Object.entries(q.body)
                        .filter(([k]) => k !== "version")
                        .map(([k, v]) => `${k}: ${String(v).slice(0, 80)}`)
                        .join(", ")}
                    </p>
                  )}
                </div>
                {q.error && q.workspaceId === ws && q.method === "PATCH" && /\/tasks\/[^/]+$/.test(q.path) && (
                  <Button onClick={() => void review(q)}>Review</Button>
                )}
                <Button variant="danger" onClick={() => void discardQueued(q.id)}>
                  Discard
                </Button>
              </li>
            ))}
          </ul>
        )}
        {queued.length > 0 && (
          <Button className="mt-3" variant="primary" busy={syncing} onClick={() => void syncQueue()}>
            Sync now
          </Button>
        )}
        <p className="mt-4 text-xs text-faint">
          Offline you can read recently opened tasks, draft tasks and edit titles, descriptions, status, priority and
          dates. Comments, files, documents and messages need a connection.
        </p>
      </Dialog>
    </>
  );
}

interface Hit {
  type: string;
  id: string;
  title: string;
  snippet: string;
  link: string;
}
export function Highlight({ text }: { text: string }) {
  // The server marks matches with control characters, so no HTML is ever interpreted.
  return (
    <>
      {text.split("\u0002").map((part, i) => {
        if (i === 0) return part;
        const [hit, rest] = part.split("\u0003");
        return (
          <span key={i}>
            <mark className="bg-accent-soft text-accent">{hit}</mark>
            {rest}
          </span>
        );
      })}
    </>
  );
}

const GROUPS: Record<string, string> = {
  task: "Tasks",
  project: "Projects",
  document: "Documents",
  member: "People",
  comment: "Comments",
  message: "Messages",
};

function Palette({ ws, onClose }: { ws: string; onClose: () => void }) {
  const router = useRouter();
  const me = useMe();
  const projects = useProjects();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [type, setType] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 220);
    return () => clearTimeout(t);
  }, [query]);
  useEffect(() => setRecent(JSON.parse(localStorage.getItem(`recent:${ws}`) ?? "[]") as string[]), [ws]);
  const results = useQuery({
    queryKey: ["w", ws, "search", debounced, type],
    queryFn: () => api<Hit[]>(`/w/${ws}/search?q=${encodeURIComponent(debounced)}${type ? `&type=${type}` : ""}`),
    enabled: debounced.length > 1,
  });
  const go = (href: string) => {
    if (debounced.length > 1)
      localStorage.setItem(
        `recent:${ws}`,
        JSON.stringify([debounced, ...recent.filter((r) => r !== debounced)].slice(0, 5)),
      );
    onClose();
    router.push(href);
  };
  const base = `/w/${ws}`;
  type Cmd = [string, () => void, ReactNode];
  const commands: Cmd[] = [
    ["Create task", () => go(`${base}/my-tasks?new=1`), <Plus key="i" size={15} />],
    ["Create project", () => go(`${base}/projects?new=1`), <Plus key="i" size={15} />],
    ["Go to my tasks", () => go(`${base}/my-tasks`), <CircleCheck key="i" size={15} />],
    ["Open notifications", () => go(`${base}/inbox`), <Inbox key="i" size={15} />],
    ["Search documents", () => setType("document"), <FileText key="i" size={15} />],
    ["Open settings", () => go(`${base}/settings`), <Settings key="i" size={15} />],
    ["Toggle theme", () => (toggleTheme(), onClose()), <SunMoon key="i" size={15} />],
    ...me
      .data!.workspaces.filter((w) => w.id !== ws)
      .map((w): Cmd => [`Switch to ${w.name}`, () => go(`/w/${w.id}`), <ChevronsUpDown key="i" size={15} />]),
    ...(projects.data ?? []).map((p): Cmd => [
      `Open project ${p.name}`,
      () => go(`${base}/p/${p.id}`),
      <Dot key="i" color={p.color} />,
    ]),
  ];
  const matching = commands
    .filter(([label]) => label.toLowerCase().includes(query.toLowerCase()))
    .slice(0, query ? 6 : 7);
  const item = "flex cursor-pointer flex-col rounded-md px-3 py-2 data-[selected=true]:bg-sunken";
  const heading =
    "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-faint";

  return (
    <D.Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <D.Dialog.Portal>
        <D.Dialog.Overlay className="fixed inset-0 z-50 bg-black/35" />
        <D.Dialog.Content
          aria-describedby={undefined}
          className="anim-pop fixed top-[12vh] left-1/2 z-50 w-[calc(100vw-24px)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-line bg-surface"
          style={{ boxShadow: "var(--shadow)" }}
        >
          <D.Dialog.Title className="sr-only">Command palette</D.Dialog.Title>
          <Command shouldFilter={false} label="Command palette">
            <Command.Input
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder="Search tasks, documents, people, or type a command"
              className="w-full border-b border-line bg-transparent px-4 py-3 outline-none"
            />
            <div className="flex gap-1 border-b border-line px-3 py-1.5">
              {["", "task", "project", "document", "message"].map((t) => (
                <button
                  key={t}
                  onClick={() => setType(t)}
                  aria-pressed={type === t}
                  className={cx("chip", type === t && "border-accent! text-accent!")}
                >
                  {t ? GROUPS[t] : "All"}
                </button>
              ))}
            </div>
            <Command.List className="scroll-thin max-h-[52vh] overflow-y-auto p-1.5">
              {results.isFetching && <p className="px-3 py-2 text-muted">Searching…</p>}
              {debounced.length > 1 && results.data?.length === 0 && !results.isFetching && (
                <p className="px-3 py-2 text-muted">Nothing matches “{debounced}”.</p>
              )}
              {Object.entries(GROUPS).map(([key, label]) => {
                const hits = (results.data ?? []).filter((h) => h.type === key);
                return (
                  hits.length > 0 && (
                    <Command.Group key={key} heading={label} className={heading}>
                      {hits.map((h) => (
                        <Command.Item
                          key={h.type + h.id}
                          value={h.type + h.id}
                          onSelect={() => go(h.link)}
                          className={item}
                        >
                          <span className="truncate font-medium">{h.title}</span>
                          {h.snippet && (
                            <span className="truncate text-xs text-muted">
                              <Highlight text={h.snippet} />
                            </span>
                          )}
                        </Command.Item>
                      ))}
                    </Command.Group>
                  )
                );
              })}
              {!query && recent.length > 0 && (
                <Command.Group heading="Recent searches" className={heading}>
                  {recent.map((r) => (
                    <Command.Item key={r} value={`recent ${r}`} onSelect={() => setQuery(r)} className={item}>
                      {r}
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {matching.length > 0 && (
                <Command.Group heading="Commands" className={heading}>
                  {matching.map(([label, run, icon]) => (
                    <Command.Item key={label} value={label} onSelect={run} className={item}>
                      <span className="row gap-2.5">
                        <span className="flex w-4 justify-center text-faint" aria-hidden>
                          {icon}
                        </span>
                        {label}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
            <p className="flex gap-4 border-t border-line px-4 py-2 text-xs text-faint max-sm:hidden" aria-hidden>
              <span>↑ ↓ to move</span>
              <span>Enter to open</span>
              <span>Esc to close</span>
            </p>
          </Command>
        </D.Dialog.Content>
      </D.Dialog.Portal>
    </D.Dialog.Root>
  );
}
