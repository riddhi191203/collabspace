"use client";
import Link from "next/link";
import { useState } from "react";
import { Button, cx, Empty, Page, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { ago, shortDate, today } from "@/lib/format";
import { useAction, useWsQuery } from "@/lib/queries";
import type { Notice } from "@/lib/types";

export default function InboxPage() {
  const inbox = useWsQuery<{ unread: number; items: Notice[] }>(["notifications"], "/notifications");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const readAll = useAction((_: void, ws) => api(`/w/${ws}/notifications/read-all`, { method: "POST" }));
  const mark = useAction(({ id, read }: { id: string; read: boolean }, ws) =>
    api(`/w/${ws}/notifications/${id}`, { method: "PATCH", body: { read } }),
  );
  if (inbox.isPending) return <Skeleton />;
  const items = (inbox.data?.items ?? []).filter((n) => !unreadOnly || !n.readAt);
  const groups = new Map<string, Notice[]>();
  for (const n of items) {
    const day = n.createdAt.slice(0, 10);
    const label = day === today() ? "Today" : shortDate(day);
    groups.set(label, [...(groups.get(label) ?? []), n]);
  }
  return (
    <Page
      title="Inbox"
      actions={
        <>
          <Button variant="ghost" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(!unreadOnly)}>
            {unreadOnly ? "Show all" : "Unread only"}
          </Button>
          {typeof Notification !== "undefined" && Notification.permission === "default" && (
            <Button variant="ghost" onClick={() => void Notification.requestPermission()}>
              Enable browser alerts
            </Button>
          )}
          <Button onClick={() => readAll.mutate()} disabled={!inbox.data?.unread}>
            Mark all as read
          </Button>
        </>
      }
    >
      {items.length === 0 ? (
        <Empty title="You are caught up" body="Assignments, mentions, comments and deadlines land here." />
      ) : (
        <div className="max-w-3xl px-4 py-3 sm:px-6">
          {[...groups].map(([day, list]) => (
            <section key={day} className="mb-5">
              <h2 className="mb-1 text-xs font-semibold text-muted">{day}</h2>
              {list.map((n) => (
                <div key={n.id} className="row border-b border-line py-2.5">
                  <span
                    className={cx("size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-accent")}
                    aria-label={n.readAt ? undefined : "Unread"}
                  />
                  <Link
                    href={n.link}
                    onClick={() => !n.readAt && mark.mutate({ id: n.id, read: true })}
                    className={cx("min-w-0 flex-1 hover:underline", !n.readAt && "font-semibold")}
                  >
                    {n.title}
                  </Link>
                  <span className="text-xs text-faint">{ago(n.createdAt)}</span>
                  <Button variant="ghost" onClick={() => mark.mutate({ id: n.id, read: !n.readAt })}>
                    {n.readAt ? "Mark unread" : "Mark read"}
                  </Button>
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
    </Page>
  );
}
