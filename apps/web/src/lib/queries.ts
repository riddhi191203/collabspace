"use client";
import type { TaskPatch } from "@collabspace/shared";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { toast } from "sonner";
import { create } from "zustand";
import { api, ApiError, errorText, OfflineError, setCsrf } from "./api";
import { cached, enqueueMutation } from "./offline";
import type { Label, Me, Member, Project, ProjectDetail, Task, Workspace } from "./types";

export const useWsId = () => String(useParams().ws);

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      const me = await cached("me", () => api<Me>("/auth/me"));
      setCsrf(me.csrfToken);
      return me;
    },
    staleTime: 60_000,
    retry: false,
  });
}

/** GET inside the current workspace. Keys start with ["w", ws] so realtime can invalidate them. */
export function useWsQuery<T>(key: unknown[], path: string | null, options: { offline?: boolean } = {}) {
  const ws = useWsId();
  return useQuery({
    queryKey: ["w", ws, ...key],
    queryFn: () => {
      const load = () => api<T>(`/w/${ws}${path}`);
      return options.offline ? cached(`${ws}${path}`, load) : load();
    },
    enabled: path !== null,
    retry: (n, e) => !(e instanceof ApiError) && n < 2,
  });
}

export const useWorkspace = () => useWsQuery<Workspace>(["info"], "", { offline: true });
export const useMembers = () => useWsQuery<Member[]>(["members"], "/members", { offline: true });
export const useProjects = () => useWsQuery<Project[]>(["projects"], "/projects", { offline: true });
export const useLabels = () => useWsQuery<Label[]>(["labels"], "/labels", { offline: true });
export const useProject = (id: string | null) =>
  useWsQuery<ProjectDetail>(["project", id], id ? `/projects/${id}` : null, { offline: true });
export const useTasks = (projectId?: string, extra = "") =>
  useWsQuery<Task[]>(
    ["tasks", projectId ?? "all", extra],
    `/tasks?${projectId ? `projectId=${projectId}&` : ""}${extra}`,
    { offline: true },
  );

export function useMemberMap() {
  const { data } = useMembers();
  return new Map((data ?? []).map((m) => [m.userId, m]));
}

/** Run a write, refresh everything in the workspace, and surface failures as a toast. */
export function useAction<V = void, R = unknown>(
  fn: (vars: V, ws: string) => Promise<R>,
  options: { success?: string; onDone?: (r: R) => void } = {},
) {
  const ws = useWsId();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (vars: V) => fn(vars, ws),
    onSuccess: (r) => {
      if (options.success) toast.success(options.success);
      options.onDone?.(r);
      void client.invalidateQueries({ queryKey: ws === "undefined" ? ["me"] : ["w", ws] });
    },
    onError: (e) => toast.error(errorText(e)),
  });
}

export interface Conflict {
  taskId: string;
  mine: Record<string, unknown>;
  current: Task;
}
export const useConflict = create<{
  conflict: (Conflict & { queueId?: string }) | null;
  set: (c: (Conflict & { queueId?: string }) | null) => void;
}>((set) => ({
  conflict: null,
  set: (conflict) => set({ conflict }),
}));

const patchLists = (client: QueryClient, ws: string, id: string, change: (t: Task) => Task) =>
  client.setQueriesData<Task[]>({ queryKey: ["w", ws, "tasks"] }, (list) =>
    list?.map((t) => (t.id === id ? change(t) : t)),
  );

const OFFLINE_FIELDS = new Set(["title", "description", "statusId", "priority", "dueDate", "startDate"]);

/** Optimistic task writes with rollback, conflict capture and offline queueing. */
export function useTaskWrites() {
  const ws = useWsId();
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ["w", ws] });

  const run = async (task: Task, changes: Record<string, unknown>, send: () => Promise<unknown>) => {
    const snapshots = client.getQueriesData<Task[]>({ queryKey: ["w", ws, "tasks"] });
    await client.cancelQueries({ queryKey: ["w", ws, "tasks"] });
    patchLists(client, ws, task.id, (t) => {
      const next = changes as Partial<Task>;
      return { ...t, ...next, fields: { ...t.fields, ...next.fields } }; // field edits are partial
    });
    try {
      await send();
      await refresh();
      return true;
    } catch (err) {
      if (err instanceof OfflineError && Object.keys(changes).every((k) => OFFLINE_FIELDS.has(k) || k === "position")) {
        const { position: _p, ...fields } = changes;
        await enqueueMutation({
          workspaceId: ws,
          method: "PATCH",
          path: `/w/${ws}/tasks/${task.id}`,
          body: { ...fields, version: task.version },
          label: `Edit ${task.key}`,
        });
        toast.message("Saved on this device. It will sync when you reconnect.");
        return false;
      }
      for (const [key, data] of snapshots) client.setQueryData(key, data);
      if (err instanceof ApiError && err.code === "VERSION_CONFLICT") {
        useConflict
          .getState()
          .set({ taskId: task.id, mine: changes, current: (err.details as { current: Task }).current });
      } else toast.error(errorText(err));
      await refresh();
      return false;
    }
  };

  return {
    update: (task: Task, changes: Omit<TaskPatch, "version">) =>
      run(task, changes, () =>
        api(`/w/${ws}/tasks/${task.id}`, { method: "PATCH", body: { ...changes, version: task.version } }),
      ),
    move: (task: Task, statusId: string, beforeId: string | null, position: number) =>
      run(task, { statusId, position }, () =>
        api(`/w/${ws}/tasks/${task.id}/move`, { method: "POST", body: { statusId, beforeId, version: task.version } }),
      ),
    create: async (projectId: string, body: { title: string; statusId?: string; [k: string]: unknown }) => {
      const path = `/w/${ws}/projects/${projectId}/tasks`;
      try {
        await api(path, { method: "POST", body, idempotencyKey: crypto.randomUUID() });
        await refresh();
        return true;
      } catch (err) {
        if (err instanceof OfflineError) {
          await enqueueMutation({ workspaceId: ws, method: "POST", path, body, label: `New task: ${body.title}` });
          toast.message("Draft saved on this device. It will be created when you reconnect.");
          return true;
        }
        toast.error(errorText(err));
        return false;
      }
    },
  };
}
