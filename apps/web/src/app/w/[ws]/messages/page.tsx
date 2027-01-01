"use client";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { can } from "@collabspace/shared";
import { ArrowLeft, BellOff, Hash, Lock, MessageSquare, Pin, Plus, Send, SmilePlus, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { MentionInput, mentionsIn, MentionText } from "@/components/comments";
import { FileList, UploadButton } from "@/components/files";
import { Avatar, Button, cx, Dialog, Empty, Field, Input, Menu, Skeleton } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useAction, useMe, useMemberMap, useMembers, useWorkspace, useWsId, useWsQuery } from "@/lib/queries";
import { sendTyping, useLive } from "@/lib/realtime";
import type { Channel, Message } from "@/lib/types";

const EMOJI = ["👍", "✅", "🎉", "👀", "❤️", "🙏"];

export default function MessagesPage() {
  return (
    <Suspense fallback={<Skeleton />}>
      <Messages />
    </Suspense>
  );
}

function Messages() {
  const ws = useWsId();
  const router = useRouter();
  const params = useSearchParams();
  const channels = useWsQuery<Channel[]>(["channels"], "/channels");
  const members = useMembers().data ?? [];
  const me = useMe().data!.user;
  const role = useWorkspace().data?.role;
  const [creating, setCreating] = useState(false);
  const [invited, setInvited] = useState<string[]>([]);
  const chosen = params.get("channel");
  const current = channels.data?.find((c) => c.id === chosen) ?? (chosen ? undefined : channels.data?.[0]);
  const go = (id: string | null) => router.replace(`/w/${ws}/messages${id ? `?channel=${id}` : ""}`);
  const create = useAction((body: object, w) => api<{ id: string }>(`/w/${w}/channels`, { method: "POST", body }), {
    onDone: (r) => (setCreating(false), go(r.id)),
  });
  const dm = useAction(
    (userId: string, w) => api<{ id: string }>(`/w/${w}/dms`, { method: "POST", body: { userId } }),
    { onDone: (r) => go(r.id) },
  );
  const allowed = !!role && can(role, "channel:create");

  const item = (c: Channel) => (
    <button
      key={c.id}
      onClick={() => go(c.id)}
      aria-current={c.id === current?.id ? "page" : undefined}
      className={cx(
        "row w-full rounded-md px-2 py-1.5 text-left text-[13px]",
        c.id === current?.id ? "bg-accent-soft text-accent" : "hover:bg-sunken",
        c.unread > 0 && !c.muted && "font-bold",
      )}
    >
      {c.kind === "DIRECT" ? (
        <Avatar id={c.name} name={c.name} size={16} />
      ) : c.kind === "PRIVATE" ? (
        <Lock size={13} />
      ) : (
        <Hash size={13} />
      )}
      <span className="flex-1 truncate">{c.name}</span>
      {c.muted && <BellOff size={11} className="text-faint" aria-label="Muted" />}
      {c.unread > 0 && !c.muted && c.id !== current?.id && (
        <span className="rounded-full bg-accent px-1.5 text-[10px] text-accent-ink" aria-label={`${c.unread} unread`}>
          {c.unread}
        </span>
      )}
    </button>
  );

  return (
    <div className="flex h-full min-h-0">
      <aside
        className={cx(
          "scroll-thin w-full shrink-0 overflow-y-auto border-r border-line p-2 sm:w-56",
          chosen && "max-sm:hidden",
        )}
        aria-label="Channels"
      >
        <div className="row justify-between px-2 py-1">
          <span className="text-xs font-medium text-faint">Channels</span>
          {allowed && (
            <button aria-label="New channel" onClick={() => setCreating(true)}>
              <Plus size={14} />
            </button>
          )}
        </div>
        {channels.data?.filter((c) => c.kind !== "DIRECT").map(item)}
        <div className="row mt-3 justify-between px-2 py-1">
          <span className="text-xs font-medium text-faint">Direct messages</span>
          {allowed && (
            <Menu
              trigger={
                <button aria-label="New direct message">
                  <Plus size={14} />
                </button>
              }
              items={members
                .filter((m) => m.userId !== me.id && m.role !== "GUEST")
                .map((m) => ({ label: m.name, onSelect: () => dm.mutate(m.userId) }))}
            />
          )}
        </div>
        {channels.data?.filter((c) => c.kind === "DIRECT").map(item)}
      </aside>
      <div className={cx("min-w-0 flex-1", !chosen && "max-sm:hidden")}>
        {current ? (
          <Conversation key={current.id} channel={current} onBack={() => go(null)} />
        ) : channels.isPending ? (
          <Skeleton />
        ) : (
          <Empty title="No channel selected" body="Channels you can read are listed on the left." />
        )}
      </div>
      <Dialog open={creating} onClose={() => setCreating(false)} title="New channel">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            create.mutate({
              name: String(f.get("name")).toLowerCase().replace(/\s+/g, "-"),
              isPrivate: f.get("private") === "on",
              memberIds: invited,
            });
          }}
        >
          <Field label="Name" hint="Lowercase letters, digits and dashes">
            <Input name="name" required maxLength={40} />
          </Field>
          <label className="row">
            <input type="checkbox" name="private" /> Private: only the people you add
          </label>
          <fieldset className="max-h-40 overflow-y-auto">
            <legend className="label">Add people</legend>
            {members
              .filter((m) => m.userId !== me.id)
              .map((m) => (
                <label key={m.userId} className="row py-0.5">
                  <input
                    type="checkbox"
                    checked={invited.includes(m.userId)}
                    onChange={() =>
                      setInvited((v) => (v.includes(m.userId) ? v.filter((x) => x !== m.userId) : [...v, m.userId]))
                    }
                  />
                  {m.name}
                </label>
              ))}
          </fieldset>
          <Button type="submit" variant="primary" busy={create.isPending}>
            Create channel
          </Button>
        </form>
      </Dialog>
    </div>
  );
}

function useMessages(channelId: string, query = "") {
  const ws = useWsId();
  return useInfiniteQuery({
    queryKey: ["w", ws, "messages", channelId, query],
    queryFn: ({ pageParam }) =>
      api<{ messages: Message[]; nextCursor: string | null }>(
        `/w/${ws}/channels/${channelId}/messages?${query}${pageParam ? `&before=${pageParam}` : ""}`,
      ),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

function Conversation({ channel, onBack }: { channel: Channel; onBack: () => void }) {
  const ws = useWsId();
  const client = useQueryClient();
  const [thread, setThread] = useState<Message | null>(null);
  const [pins, setPins] = useState(false);
  const feed = useMessages(channel.id);
  const pinned = useMessages(channel.id, "pinned=true");
  const messages = [...(feed.data?.pages ?? [])].reverse().flatMap((p) => p.messages);
  const end = useRef<HTMLDivElement>(null);
  const last = messages.at(-1)?.id;

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
    void api(`/w/${ws}/channels/${channel.id}/state`, { method: "PUT", body: { read: true } })
      .then(() => client.invalidateQueries({ queryKey: ["w", ws, "channels"] }))
      .catch(() => {});
  }, [last, ws, channel.id, client]);

  const mute = useAction((muted: boolean, w) =>
    api(`/w/${w}/channels/${channel.id}/state`, { method: "PUT", body: { muted } }),
  );
  const pinnedList = pinned.data?.pages[0]?.messages ?? [];

  return (
    <div className="flex h-full min-h-0">
      <div className={cx("flex min-w-0 flex-1 flex-col", thread && "max-lg:hidden")}>
        <header className="row h-11 shrink-0 border-b border-line px-3">
          <Button icon variant="ghost" className="sm:hidden!" aria-label="All channels" onClick={onBack}>
            <ArrowLeft size={15} />
          </Button>
          <h2 className="truncate font-semibold">{channel.kind === "DIRECT" ? channel.name : `# ${channel.name}`}</h2>
          <span className="flex-1" />
          <Button variant="ghost" aria-pressed={pins} onClick={() => setPins(!pins)}>
            <Pin size={13} /> {pinnedList.length}
          </Button>
          <Button variant="ghost" onClick={() => mute.mutate(!channel.muted)}>
            {channel.muted ? "Unmute" : "Mute"}
          </Button>
        </header>
        {pins && (
          <div className="max-h-40 overflow-y-auto border-b border-line bg-sunken px-4 py-2 text-[13px]">
            {pinnedList.length === 0
              ? "Nothing pinned yet."
              : pinnedList.map((m) => (
                  <p key={m.id} className="truncate">
                    📌 {m.body}
                  </p>
                ))}
          </div>
        )}
        <div
          className="scroll-thin min-h-0 flex-1 overflow-y-auto px-3 py-2"
          role="log"
          aria-live="polite"
          aria-label="Messages"
        >
          {feed.hasNextPage && (
            <Button
              className="mx-auto mb-2 flex!"
              busy={feed.isFetchingNextPage}
              onClick={() => void feed.fetchNextPage()}
            >
              Load earlier messages
            </Button>
          )}
          {feed.isPending ? (
            <Skeleton rows={4} />
          ) : messages.length === 0 ? (
            <p className="py-8 text-muted">This is the start of the conversation.</p>
          ) : (
            messages.map((m) => <Row key={m.id} channel={channel} message={m} onThread={() => setThread(m)} />)
          )}
          <div ref={end} />
        </div>
        <Composer channel={channel} />
      </div>
      {thread && (
        <Thread
          channel={channel}
          root={messages.find((m) => m.id === thread.id) ?? thread}
          onClose={() => setThread(null)}
        />
      )}
    </div>
  );
}

function Thread({ channel, root, onClose }: { channel: Channel; root: Message; onClose: () => void }) {
  const replies = useMessages(channel.id, `parentId=${root.id}`);
  const list = [...(replies.data?.pages ?? [])].reverse().flatMap((p) => p.messages);
  return (
    <aside className="flex w-full flex-col border-l border-line lg:w-80" aria-label="Thread">
      <header className="row h-11 shrink-0 justify-between border-b border-line px-3">
        <h3 className="font-semibold">Thread</h3>
        <Button icon variant="ghost" aria-label="Close thread" onClick={onClose}>
          <X size={15} />
        </Button>
      </header>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-3 py-2">
        <Row channel={channel} message={root} />
        <hr className="my-2 border-line" />
        {list.map((m) => (
          <Row key={m.id} channel={channel} message={m} />
        ))}
      </div>
      <Composer channel={channel} parentId={root.id} />
    </aside>
  );
}

function Row({ channel, message: m, onThread }: { channel: Channel; message: Message; onThread?: () => void }) {
  const members = useMemberMap();
  const me = useMe().data!.user;
  const [editing, setEditing] = useState<string | null>(null);
  const name = members.get(m.authorId ?? "")?.name ?? "Former member";
  const call = useAction(
    (
      {
        path = "",
        method = "POST",
        body,
      }: { path?: string; method?: "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown },
      ws,
    ) => api(`/w/${ws}/channels/${channel.id}/messages/${m.id}${path}`, { method, body }),
    { onDone: () => setEditing(null) },
  );
  const grouped = new Map<string, string[]>();
  for (const r of m.reactions) grouped.set(r.emoji, [...(grouped.get(r.emoji) ?? []), r.userId]);
  const react = (emoji: string) => call.mutate({ path: "/reactions", body: { emoji } });

  return (
    <div className="group flex gap-2.5 rounded-md px-1 py-1.5 hover:bg-sunken/60">
      <Avatar id={m.authorId ?? "former"} name={name} size={28} />
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted">
          <span className="font-semibold text-ink">{name}</span>{" "}
          {new Date(m.createdAt).toLocaleString(undefined, {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })}
          {m.editedAt && " (edited)"}
          {m.pinned && " · pinned"}
        </p>
        {m.deletedAt ? (
          <p className="text-faint italic">Message deleted</p>
        ) : editing !== null ? (
          <form
            className="row"
            onSubmit={(e) => (
              e.preventDefault(),
              editing.trim() && call.mutate({ method: "PATCH", body: { body: editing.trim() } })
            )}
          >
            <Input
              autoFocus
              value={editing}
              onChange={(e) => setEditing(e.target.value)}
              aria-label="Edit message"
              onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
            />
            <Button type="submit">Save</Button>
          </form>
        ) : (
          <p className="break-words whitespace-pre-wrap">
            <MentionText body={m.body} />
          </p>
        )}
        {m.attachments.length > 0 && (
          <div className="mt-1">
            <FileList files={m.attachments} canDelete={m.authorId === me.id} />
          </div>
        )}
        <div className="row mt-0.5 flex-wrap">
          {[...grouped].map(([emoji, users]) => (
            <button
              key={emoji}
              onClick={() => react(emoji)}
              aria-pressed={users.includes(me.id)}
              title={users.map((u) => members.get(u)?.name).join(", ")}
              className={cx("chip", users.includes(me.id) && "border-accent! bg-accent-soft")}
            >
              {emoji} {users.length}
            </button>
          ))}
          {onThread && m.replyCount > 0 && (
            <button className="text-xs font-medium text-accent hover:underline" onClick={onThread}>
              {m.replyCount} {m.replyCount === 1 ? "reply" : "replies"}
            </button>
          )}
        </div>
      </div>
      {!m.deletedAt && (
        <div className="row h-6 self-start opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
          <Menu
            trigger={
              <button aria-label="Add reaction">
                <SmilePlus size={14} />
              </button>
            }
            items={EMOJI.map((e) => ({ label: e, onSelect: () => react(e) }))}
          />
          {onThread && (
            <button aria-label="Reply in thread" onClick={onThread}>
              <MessageSquare size={14} />
            </button>
          )}
          <Menu
            trigger={
              <button aria-label="Message actions" className="text-xs">
                •••
              </button>
            }
            items={[
              {
                label: m.pinned ? "Unpin" : "Pin",
                onSelect: () => call.mutate({ path: "/pin", method: "PUT", body: { pinned: !m.pinned } }),
              },
              ...(m.authorId === me.id ? [{ label: "Edit", onSelect: () => setEditing(m.body) }] : []),
              { label: "Delete", danger: true, onSelect: () => call.mutate({ method: "DELETE" }) },
            ]}
          />
          {m.authorId === me.id && m.attachments.length === 0 && <UploadButton query={`messageId=${m.id}`} label="" />}
        </div>
      )}
    </div>
  );
}

function Composer({ channel, parentId = null }: { channel: Channel; parentId?: string | null }) {
  const ws = useWsId();
  const client = useQueryClient();
  const members = useMembers().data ?? [];
  const [draft, setDraft] = useState("");
  const [failed, setFailed] = useState<{ body: string; clientId: string } | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const typing = useLive((s) => s.typing);
  const typers = Object.entries(typing)
    .filter(([k]) => k.startsWith(`${channel.id}:`))
    .map(([, v]) => v.name);

  // The same clientId is reused on retry, so a message can never be posted twice.
  const send = async (body: string, clientId = crypto.randomUUID()) => {
    setSending(body);
    setFailed(null);
    setDraft("");
    try {
      await api(`/w/${ws}/channels/${channel.id}/messages`, {
        method: "POST",
        body: { body, clientId, parentId, mentionIds: mentionsIn(body, members) },
      });
      await client.invalidateQueries({ queryKey: ["w", ws, "messages", channel.id] });
    } catch (e) {
      setFailed({ body, clientId });
      toast.error(errorText(e));
    } finally {
      setSending(null);
    }
  };

  return (
    <div className="shrink-0 border-t border-line p-2">
      {sending && <p className="px-1 pb-1 text-xs text-faint">Sending: {sending.slice(0, 80)}</p>}
      {failed && (
        <div className="row mb-1 rounded-md bg-danger-soft px-2 py-1 text-xs text-danger">
          <span className="flex-1 truncate">Not sent: {failed.body}</span>
          <Button onClick={() => void send(failed.body, failed.clientId)}>Retry</Button>
        </div>
      )}
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <MentionInput
            value={draft}
            onChange={setDraft}
            enterSends
            onType={() => sendTyping({ channelId: channel.id })}
            onSubmit={() => void send(draft.trim())}
            placeholder={parentId ? "Reply…" : "Write a message. Enter sends."}
          />
        </div>
        <Button
          variant="primary"
          icon
          aria-label="Send"
          disabled={!draft.trim()}
          onClick={() => void send(draft.trim())}
        >
          <Send size={14} />
        </Button>
      </div>
      <p className="h-4 px-1 text-xs text-faint" aria-live="polite">
        {typers.length > 0 && `${typers.join(", ")} ${typers.length === 1 ? "is" : "are"} typing…`}
      </p>
    </div>
  );
}
