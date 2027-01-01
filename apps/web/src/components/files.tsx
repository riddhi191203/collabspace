"use client";
import { Paperclip, Trash2 } from "lucide-react";
import { useRef } from "react";
import { api } from "@/lib/api";
import { bytes } from "@/lib/format";
import { useAction, useWsId } from "@/lib/queries";
import type { FileMeta } from "@/lib/types";
import { Button } from "./ui";

export const fileUrl = (ws: string, id: string) => `/api/v1/w/${ws}/files/${id}`;

export function FileList({ files, canDelete }: { files: FileMeta[]; canDelete?: boolean }) {
  const ws = useWsId();
  const remove = useAction((id: string, w) => api(`/w/${w}/files/${id}`, { method: "DELETE" }), {
    success: "File deleted",
  });
  return (
    <ul className="space-y-1">
      {files.map((f) => (
        <li key={f.id} className="row">
          {f.mime.startsWith("image/") ? (
            <img
              src={fileUrl(ws, f.id)}
              alt=""
              className="size-9 rounded border border-line object-cover"
              loading="lazy"
            />
          ) : (
            <Paperclip size={14} className="text-faint" />
          )}
          <a
            href={fileUrl(ws, f.id)}
            className="min-w-0 truncate text-accent hover:underline"
            target="_blank"
            rel="noreferrer"
          >
            {f.name}
          </a>
          <span className="key">{bytes(f.size)}</span>
          {canDelete && (
            <Button variant="ghost" icon aria-label={`Delete ${f.name}`} onClick={() => remove.mutate(f.id)}>
              <Trash2 size={13} />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function UploadButton({ query, label = "Attach file" }: { query: string; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const upload = useAction(
    (file: File, ws) => {
      const form = new FormData();
      form.append("file", file);
      return api(`/w/${ws}/files?${query}`, { method: "POST", body: form });
    },
    { success: "File uploaded" },
  );
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) upload.mutate(file);
          e.target.value = "";
        }}
      />
      <Button busy={upload.isPending} onClick={() => input.current?.click()}>
        <Paperclip size={13} /> {label}
      </Button>
    </>
  );
}
