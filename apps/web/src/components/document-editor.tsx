"use client";
import { HocuspocusProvider } from "@hocuspocus/provider";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import { ArrowLeft, ImagePlus, Star, Table2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import * as Y from "yjs";
import { api, errorText } from "@/lib/api";
import { ago, downloadFile, personColor } from "@/lib/format";
import { useAction, useMe, useMemberMap, useWsId, useWsQuery } from "@/lib/queries";
import { freshTicket, REALTIME_URL } from "@/lib/realtime";
import type { Comment } from "@/lib/types";
import { Comments } from "./comments";
import { baseExtensions, Toolbar } from "./editor";
import { Avatar, Button, ConfirmButton, Dot, Menu, Skeleton } from "./ui";

interface DocDetail {
  id: string;
  title: string;
  canWrite: boolean;
  favorite: boolean;
  updatedAt: string;
  comments: Comment[];
  versions: { id: string; authorId: string | null; createdAt: string; text: string }[];
}

const TEMPLATES: Record<string, string> = {
  meeting: "## Attendees\n\n- \n\n## Agenda\n\n1. \n\n## Decisions\n\n- \n\n## Actions\n\n- [ ] ",
  spec: "## Problem\n\n\n## Goals\n\n- \n\n## Out of scope\n\n- \n\n## Proposal\n\n\n## Open questions\n\n- [ ] ",
};

type Conn = "connecting" | "synced" | "offline" | "denied";

export default function DocumentEditor({ id }: { id: string }) {
  return (
    <Suspense fallback={<Skeleton />}>
      <Loader id={id} />
    </Suspense>
  );
}

function Loader({ id }: { id: string }) {
  const doc = useWsQuery<DocDetail>(["document", id], `/documents/${id}`);
  const [provider, setProvider] = useState<HocuspocusProvider | null>(null);
  const [state, setState] = useState<Conn>("connecting");

  useEffect(() => {
    const p = new HocuspocusProvider({
      url: `${REALTIME_URL.replace(/^http/, "ws")}/collab`,
      name: id,
      document: new Y.Doc(),
      token: freshTicket,
      onSynced: () => setState("synced"),
      onDisconnect: () => setState((s) => (s === "denied" ? s : "offline")),
      onAuthenticationFailed: () => setState("denied"),
      onClose: ({ event }) => {
        if (event.code !== 4403) return;
        setState("denied");
        p.destroy();
      },
    });
    setProvider(p);
    return () => p.destroy();
  }, [id]);

  if (doc.error || state === "denied")
    return (
      <p role="alert" className="p-6">
        You no longer have access to this document.
      </p>
    );
  if (!doc.data || !provider) return <Skeleton />;
  return <Editor key={provider.configuration.name} doc={doc.data} provider={provider} conn={state} />;
}

function Editor({ doc, provider, conn }: { doc: DocDetail; provider: HocuspocusProvider; conn: Conn }) {
  const ws = useWsId();
  const router = useRouter();
  const me = useMe().data!.user;
  const members = useMemberMap();
  const template = useSearchParams().get("template");
  const [peers, setPeers] = useState<{ name: string; color: string; id: string }[]>([]);
  const [title, setTitle] = useState<string | null>(null);
  const importer = useRef<HTMLInputElement>(null);
  const picture = useRef<HTMLInputElement>(null);
  const call = useAction(
    (
      {
        path = "",
        method = "POST",
        body,
      }: { path?: string; method?: "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown },
      w,
    ) => api(`/w/${w}/documents/${doc.id}${path}`, { method, body }),
  );

  const editor = useEditor({
    extensions: [
      // Yjs owns undo history so people only undo their own changes.
      StarterKit.configure({ undoRedo: false, link: { openOnClick: false, protocols: ["http", "https", "mailto"] } }),
      ...baseExtensions("Start writing. Use the toolbar for headings, lists and tables."),
      TableKit.configure({ table: { resizable: false } }),
      Image,
      Collaboration.configure({ document: provider.document }),
      CollaborationCaret.configure({ provider, user: { name: me.name, color: personColor(me.id), id: me.id } }),
    ],
    editable: doc.canWrite,
    immediatelyRender: false,
    editorProps: { attributes: { class: "prose-editor min-h-[50vh] pb-24", "aria-label": "Document body" } },
  });

  useEffect(() => editor?.setEditable(doc.canWrite), [editor, doc.canWrite]);
  useEffect(() => {
    if (editor && conn === "synced" && template && TEMPLATES[template] && editor.isEmpty && doc.canWrite)
      editor.commands.setContent(TEMPLATES[template], { contentType: "markdown" });
  }, [editor, conn, template, doc.canWrite]);
  useEffect(() => {
    const awareness = provider.awareness!;
    const update = () => {
      const seen = new Map<string, { name: string; color: string; id: string }>();
      for (const s of awareness.getStates().values()) if (s.user) seen.set(s.user.id, s.user);
      setPeers([...seen.values()].filter((u) => u.id !== me.id));
    };
    awareness.on("change", update);
    update();
    return () => awareness.off("change", update);
  }, [provider, me.id]);

  const restore = async (versionId: string) => {
    try {
      const { state } = await api<{ state: string }>(`/w/${ws}/documents/${doc.id}/versions/${versionId}`);
      const old = new Y.Doc();
      Y.applyUpdate(
        old,
        Uint8Array.from(atob(state), (c) => c.charCodeAt(0)),
      );
      // Applied as new edits: earlier history stays intact.
      editor!.commands.setContent(yXmlFragmentToProsemirrorJSON(old.getXmlFragment("default")));
      toast.success("Version restored as a new change");
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  const upload = async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    try {
      const saved = await api<{ id: string; name: string }>(`/w/${ws}/files?documentId=${doc.id}`, {
        method: "POST",
        body: form,
      });
      editor!
        .chain()
        .focus()
        .setImage({ src: `/api/v1/w/${ws}/files/${saved.id}`, alt: saved.name })
        .run();
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  if (!editor) return <Skeleton />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-1.5">
        <Link href={`/w/${ws}/documents`} className="btn btn-ghost btn-icon sm:hidden!" aria-label="All documents">
          <ArrowLeft size={15} />
        </Link>
        {doc.canWrite ? (
          <div className="min-w-0 max-sm:order-last max-sm:w-full">
            <Toolbar
              editor={editor}
              extra={
                <>
                  <button
                    className="btn btn-ghost btn-icon h-7! w-7!"
                    aria-label="Insert table"
                    title="Insert table"
                    onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
                  >
                    <Table2 size={14} />
                  </button>
                  <button
                    className="btn btn-ghost btn-icon h-7! w-7!"
                    aria-label="Insert image"
                    title="Insert image"
                    onClick={() => picture.current?.click()}
                  >
                    <ImagePlus size={14} />
                  </button>
                  {editor.isActive("table") && (
                    <>
                      <Button variant="ghost" onClick={() => editor.chain().focus().addRowAfter().run()}>
                        + Row
                      </Button>
                      <Button variant="ghost" onClick={() => editor.chain().focus().addColumnAfter().run()}>
                        + Column
                      </Button>
                      <Button variant="ghost" onClick={() => editor.chain().focus().deleteTable().run()}>
                        Delete table
                      </Button>
                    </>
                  )}
                </>
              }
            />
          </div>
        ) : (
          <span className="chip">Read only</span>
        )}
        <span className="flex-1" />
        <span className="row text-xs text-muted" role="status">
          <Dot color={conn === "synced" ? "#15803d" : "#d97706"} className="size-2!" />
          {conn === "synced" ? "Synced" : conn === "offline" ? "Offline: edits are kept and will sync" : "Connecting…"}
        </span>
        <span className="flex -space-x-1" aria-label={`${peers.length} others editing`}>
          {peers.map((p) => (
            <Avatar key={p.id} id={p.id} name={`${p.name} is here`} size={22} />
          ))}
        </span>
        <Button
          icon
          variant="ghost"
          aria-label="Favourite"
          aria-pressed={doc.favorite}
          onClick={() => call.mutate({ path: "/favorite", method: "PUT", body: { favorite: !doc.favorite } })}
        >
          <Star size={14} className={doc.favorite ? "fill-[#d97706] text-[#d97706]" : ""} />
        </Button>
        <Menu
          trigger={<Button variant="ghost">Markdown</Button>}
          items={[
            {
              label: "Export as Markdown",
              onSelect: () => downloadFile(`${doc.title}.md`, editor.getMarkdown(), "text/markdown"),
            },
            ...(doc.canWrite ? [{ label: "Import Markdown…", onSelect: () => importer.current?.click() }] : []),
          ]}
        />
        <input
          ref={importer}
          type="file"
          accept=".md,text/markdown"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file && file.size < 500_000)
              void file.text().then((md) => editor.commands.insertContent(md, { contentType: "markdown" }));
            else if (file) toast.error("Choose a Markdown file under 500 KB");
            e.target.value = "";
          }}
        />
        <input
          ref={picture}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            if (e.target.files?.[0]) void upload(e.target.files[0]);
            e.target.value = "";
          }}
        />
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto bg-surface">
        <div className="mx-auto max-w-3xl px-5 py-8">
          <input
            aria-label="Document title"
            className="mb-4 w-full bg-transparent font-display text-3xl font-bold tracking-tight"
            readOnly={!doc.canWrite}
            value={title ?? doc.title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => {
              if (title?.trim() && title !== doc.title) call.mutate({ method: "PATCH", body: { title: title.trim() } });
              setTitle(null);
            }}
          />
          <EditorContent editor={editor} />
          <section className="mt-6 border-t border-line pt-4">
            <h2 className="mb-2 font-semibold">Comments</h2>
            <Comments
              comments={doc.comments}
              canComment
              onAdd={(body, mentionIds) => call.mutateAsync({ path: "/comments", body: { body, mentionIds } })}
            />
          </section>
          <details className="mt-6 border-t border-line pt-4">
            <summary className="cursor-pointer font-semibold">Version history ({doc.versions.length})</summary>
            <ul className="mt-2">
              {doc.versions.map((v) => (
                <li key={v.id} className="row border-b border-line py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px]">
                      {members.get(v.authorId ?? "")?.name ?? "Someone"}, {ago(v.createdAt)}
                    </p>
                    <p className="truncate text-xs text-muted">{v.text || "Empty document"}</p>
                  </div>
                  {doc.canWrite && <Button onClick={() => void restore(v.id)}>Restore</Button>}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-faint">
              A snapshot is kept at most every 10 minutes, up to 30 per document.
            </p>
          </details>
          {doc.canWrite && (
            <ConfirmButton
              className="mt-6"
              label="Delete this document?"
              onConfirm={() =>
                call.mutate({ method: "DELETE" }, { onSuccess: () => router.push(`/w/${ws}/documents`) })
              }
            >
              Delete document
            </ConfirmButton>
          )}
        </div>
      </div>
    </div>
  );
}
