"use client";
import Dexie, { type Table } from "dexie";
import { create } from "zustand";
import { api, ApiError, OfflineError } from "./api";

export interface Queued {
  id: string;
  workspaceId: string;
  method: "POST" | "PATCH";
  path: string;
  body: Record<string, unknown>;
  label: string;
  createdAt: number;
  error?: string;
}

class OfflineDb extends Dexie {
  cache!: Table<{ key: string; data: unknown; at: number }, string>;
  queue!: Table<Queued, string>;
  constructor() {
    super("collabspace");
    this.version(1).stores({ cache: "key, at", queue: "id, createdAt, workspaceId" });
  }
}
let instance: OfflineDb | null = null;
const store = () => (instance ??= new OfflineDb());

export const useSync = create<{ queued: Queued[]; syncing: boolean; refresh: () => Promise<void> }>((set) => ({
  queued: [],
  syncing: false,
  refresh: async () => set({ queued: await store().queue.orderBy("createdAt").toArray() }),
}));

/** Network first, falling back to the last copy seen on this device. */
export async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  try {
    const data = await load();
    void store()
      .cache.put({ key, data, at: Date.now() })
      .then(async () => {
        const extra = (await store().cache.count()) - 100;
        if (extra > 0) await store().cache.orderBy("at").limit(extra).delete();
      })
      .catch(() => {});
    return data;
  } catch (err) {
    if (err instanceof OfflineError) {
      const hit = await store()
        .cache.get(key)
        .catch(() => undefined);
      if (hit) return hit.data as T;
    }
    // Lost access: drop anything cached for it.
    if (err instanceof ApiError && (err.status === 403 || err.status === 404)) void store().cache.delete(key);
    throw err;
  }
}

export async function enqueueMutation(m: Omit<Queued, "id" | "createdAt">) {
  await store().queue.add({ ...m, id: crypto.randomUUID(), createdAt: Date.now() });
  await useSync.getState().refresh();
}
export async function discardQueued(id: string) {
  await store().queue.delete(id);
  await useSync.getState().refresh();
}
export async function clearOffline() {
  await store().cache.clear();
  await store().queue.clear();
  await useSync.getState().refresh();
}

/**
 * Replays queued writes in order. Each carries an idempotency key, and the server re-checks
 * permissions and versions. Rejected items stay in the queue for the person to review.
 */
export async function syncQueue(): Promise<number> {
  if (useSync.getState().syncing) return 0;
  useSync.setState({ syncing: true });
  let sent = 0;
  try {
    for (const item of await store().queue.orderBy("createdAt").toArray()) {
      if (item.error) continue;
      try {
        await api(item.path, { method: item.method, body: item.body, idempotencyKey: item.id });
        await store().queue.delete(item.id);
        sent++;
      } catch (err) {
        if (err instanceof OfflineError || (err instanceof ApiError && err.code === "CSRF")) break;
        const conflict = err instanceof ApiError && err.code === "VERSION_CONFLICT";
        await store().queue.update(item.id, {
          error: conflict ? "Someone else changed this task while you were offline." : (err as Error).message,
        });
      }
    }
  } finally {
    useSync.setState({ syncing: false });
    await useSync.getState().refresh();
  }
  return sent;
}
