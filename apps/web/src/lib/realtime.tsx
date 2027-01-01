"use client";
import type { ClientToServer, DomainEvent, PresenceUser, ServerToClient } from "@collabspace/shared";
import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { io, type Socket } from "socket.io-client";
import { toast } from "sonner";
import { create } from "zustand";
import { api } from "./api";
import { syncQueue, useSync } from "./offline";

export const REALTIME_URL = process.env.NEXT_PUBLIC_REALTIME_URL!;

type Status = "connecting" | "live" | "offline";
export const useLive = create<{
  status: Status;
  presence: PresenceUser[];
  typing: Record<string, { name: string; at: number }>;
  socket: Socket<ServerToClient, ClientToServer> | null;
}>(() => ({ status: "connecting", presence: [], typing: {}, socket: null }));

export const sendTyping = (target: { projectId?: string; channelId?: string }) =>
  useLive.getState().socket?.emit("typing", target);
export const freshTicket = () => api<{ ticket: string }>("/auth/ticket").then((r) => r.ticket);

/** One socket per open workspace. Events only invalidate caches; data is always refetched over REST. */
export function useRealtime(ws: string) {
  const client = useQueryClient();
  const router = useRouter();
  const path = usePathname();
  const cursor = useRef<number | null>(null);
  const focus = /\/p\/([^/]+)/.exec(path)?.[1] ?? null;
  const focusRef = useRef(focus);
  focusRef.current = focus;

  useEffect(() => {
    useLive.getState().socket?.emit("focus", { projectId: focus });
  }, [focus]);

  useEffect(() => {
    cursor.current = null;
    const socket: Socket<ServerToClient, ClientToServer> = io(REALTIME_URL, {
      // A new single-purpose ticket for every (re)connection attempt.
      auth: (cb) =>
        void freshTicket().then(
          (ticket) => cb({ ticket }),
          () => cb({ ticket: "" }),
        ),
      reconnectionDelay: 500,
      reconnectionDelayMax: 15_000,
    });
    useLive.setState({ socket, status: "connecting" });
    const seen = new Set<number>();
    let pending = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const invalidate = (key: string) => {
      pending.add(key);
      timer ??= setTimeout(() => {
        const keys = pending;
        pending = new Set();
        timer = null;
        if (keys.has("*")) void client.invalidateQueries({ queryKey: ["w", ws] });
        else for (const k of keys) void client.invalidateQueries({ queryKey: ["w", ws, k] });
      }, 120);
    };

    const flush = async () => {
      await useSync.getState().refresh();
      const sent = await syncQueue();
      if (sent) {
        toast.success(`Synced ${sent} offline change${sent === 1 ? "" : "s"}`);
        invalidate("*");
      }
    };

    socket.on("connect", () => {
      const since = cursor.current;
      socket.emit("subscribe", { workspaceId: ws, since }, (r) => {
        if (!r.ok) return;
        // On the first join too: something may have changed between the initial fetch and now.
        if (r.resync || since === null) invalidate("*");
        cursor.current = r.cursor;
        useLive.setState({ status: "live" });
        socket.emit("focus", { projectId: focusRef.current });
        void flush();
      });
    });
    socket.on("disconnect", () => useLive.setState({ status: "offline", presence: [] }));
    socket.on("connect_error", () => useLive.setState({ status: "offline" }));
    socket.on("event", (e: DomainEvent) => {
      if (e.seq) {
        if (seen.has(e.seq)) return;
        seen.add(e.seq);
        if (seen.size > 500) seen.delete(seen.values().next().value!);
        cursor.current = Math.max(cursor.current ?? 0, e.seq);
      }
      const area = e.type.split(".")[0]!;
      if (area === "task" || area === "comment")
        ["tasks", "task", "home", "projects", "activity", "schedule", "analytics"].forEach(invalidate);
      else if (area === "message" || area === "channel") ["messages", "channels"].forEach(invalidate);
      else if (area === "document") ["documents", "document"].forEach(invalidate);
      else invalidate("*");
    });
    socket.on("notification", () => {
      invalidate("notifications");
      if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.hidden)
        new Notification("CollabSpace", { body: "You have a new notification" });
    });
    socket.on("presence", (presence) => useLive.setState({ presence }));
    socket.on("typing", (t) => {
      const key = `${t.room}:${t.userId}`;
      useLive.setState((s) => ({ typing: { ...s.typing, [key]: { name: t.name, at: Date.now() } } }));
      setTimeout(() => {
        useLive.setState((s) => {
          if (Date.now() - (s.typing[key]?.at ?? 0) < 2500) return s;
          const { [key]: _gone, ...typing } = s.typing;
          return { typing };
        });
      }, 2600);
    });
    socket.on("revoked", () => {
      client.removeQueries({ queryKey: ["w", ws] });
      toast.error("Your access to this workspace was removed");
      void client.invalidateQueries({ queryKey: ["me"] });
      router.replace("/app");
    });

    const online = () => void flush();
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("online", online);
      socket.disconnect();
      useLive.setState({ socket: null, presence: [] });
    };
  }, [ws, client, router]);
}
