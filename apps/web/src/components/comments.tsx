"use client";
import { useState } from "react";
import { ago } from "@/lib/format";
import { useMemberMap, useMembers } from "@/lib/queries";
import type { Comment } from "@/lib/types";
import { Avatar, Button } from "./ui";

/** `@Full Name` in the text becomes a mention of that member. */
export const mentionsIn = (text: string, members: { userId: string; name: string }[]) =>
  members.filter((m) => text.includes(`@${m.name}`)).map((m) => m.userId);

export function MentionText({ body }: { body: string }) {
  const members = useMembers().data ?? [];
  const names = members.map((m) => `@${m.name}`).filter((n) => body.includes(n));
  if (!names.length) return <>{body}</>;
  const pattern = new RegExp(`(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  return (
    <>
      {body.split(pattern).map((part, i) =>
        names.includes(part) ? (
          <span key={i} className="rounded bg-accent-soft px-0.5 font-medium text-accent">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** Textarea with an @-mention picker. Ctrl/Cmd+Enter, or Enter when `enterSends`, submits. */
export function MentionInput({
  value,
  onChange,
  onSubmit,
  placeholder,
  enterSends,
  onType,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  placeholder: string;
  enterSends?: boolean;
  onType?: () => void;
}) {
  const members = useMembers().data ?? [];
  const partial = /(?:^|\s)@([\p{L} ]{0,30})$/u.exec(value)?.[1];
  const suggestions =
    partial === undefined
      ? []
      : members
          .filter((m) => m.name.toLowerCase().startsWith(partial.toLowerCase()) && m.name !== partial.trim())
          .slice(0, 5);
  const pick = (name: string) => onChange(value.replace(/@[\p{L} ]{0,30}$/u, `@${name} `));
  return (
    <div className="relative">
      {suggestions.length > 0 && (
        <ul
          className="panel absolute bottom-full left-0 z-10 mb-1 w-56 p-1"
          style={{ boxShadow: "var(--shadow)" }}
          aria-label="Mention a teammate"
        >
          {suggestions.map((m) => (
            <li key={m.userId}>
              <button
                type="button"
                className="row w-full rounded-md px-2 py-1 text-left hover:bg-sunken"
                onMouseDown={(e) => (e.preventDefault(), pick(m.name))}
              >
                <Avatar id={m.userId} name={m.name} size={18} /> {m.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        className="input resize-none"
        rows={2}
        value={value}
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={(e) => (onChange(e.target.value), onType?.())}
        onKeyDown={(e) => {
          if (e.key === "Tab" && suggestions[0]) {
            e.preventDefault();
            pick(suggestions[0].name);
          } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey || (enterSends && !e.shiftKey))) {
            e.preventDefault();
            if (value.trim()) onSubmit();
          }
        }}
      />
    </div>
  );
}

export function Comments({
  comments,
  onAdd,
  canComment,
}: {
  comments: Comment[];
  onAdd: (body: string, mentionIds: string[]) => Promise<unknown>;
  canComment: boolean;
}) {
  const members = useMemberMap();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await onAdd(draft.trim(), mentionsIn(draft, [...members.values()]));
      setDraft("");
    } catch {
      /* the caller reports the error; keep the draft */
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      {comments.map((c) => {
        const name = c.system ? "Automation" : (members.get(c.authorId ?? "")?.name ?? "Former member");
        return (
          <div key={c.id} className="flex gap-2.5">
            <Avatar id={c.authorId ?? "system"} name={name} />
            <div className="min-w-0">
              <p className="text-xs text-muted">
                <span className="font-semibold text-ink">{name}</span> {ago(c.createdAt)}
              </p>
              <p className="break-words whitespace-pre-wrap">
                <MentionText body={c.body} />
              </p>
            </div>
          </div>
        );
      })}
      {canComment && (
        <>
          <MentionInput
            value={draft}
            onChange={setDraft}
            onSubmit={() => void submit()}
            placeholder="Write a comment. Use @ to mention someone."
          />
          <Button variant="primary" busy={busy} disabled={!draft.trim()} onClick={() => void submit()}>
            Comment
          </Button>
        </>
      )}
    </div>
  );
}
