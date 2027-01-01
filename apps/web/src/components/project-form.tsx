"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, errorText } from "@/lib/api";
import { Button, Field, Input, Select } from "./ui";

const keyFrom = (name: string) => {
  const words = name
    .replace(/[^a-zA-Z0-9 ]/g, "")
    .split(/\s+/)
    .filter(Boolean);
  const key = words.length > 1 ? words.map((w) => w[0]).join("") : (words[0] ?? "").slice(0, 3);
  return key
    .toUpperCase()
    .replace(/^[0-9]+/, "")
    .slice(0, 6);
};

export function ProjectForm({ ws, onCreated }: { ws: string; onCreated: (id: string) => void }) {
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const templates = useQuery({
    queryKey: ["w", ws, "templates"],
    queryFn: () =>
      api<{ id: string; name: string; columns: number; tasks: number; canDelete: boolean }[]>(`/w/${ws}/templates`),
  });
  const [template, setTemplate] = useState("kanban");
  const saved = templates.data?.find((t) => t.id === template);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true);
        setError("");
        try {
          const project = await api<{ id: string }>(`/w/${ws}/projects`, {
            method: "POST",
            body: {
              name,
              key: key ?? keyFrom(name),
              ...(saved ? { templateId: saved.id } : { template }),
              color: f.get("color"),
              isPrivate: f.get("private") === "on",
              description: f.get("description"),
            },
          });
          await client.invalidateQueries({ queryKey: ["w", ws] });
          onCreated(project.id);
        } catch (err) {
          setError(errorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label="Name" error={error}>
        <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoFocus />
      </Field>
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <Field label="Task ID prefix" hint="2 to 6 letters, like ENG">
          <Input
            value={key ?? keyFrom(name)}
            onChange={(e) => setKey(e.target.value.toUpperCase())}
            required
            minLength={2}
            maxLength={6}
          />
        </Field>
        <Field label="Colour">
          <Input type="color" name="color" defaultValue="#2745d6" className="w-16!" />
        </Field>
      </div>
      <Field label="Template">
        <Select value={template} onChange={(e) => setTemplate(e.target.value)}>
          <option value="kanban">Simple board: To do, In progress, Done</option>
          <option value="software">Software: Backlog to Review to Done</option>
          <option value="marketing">Content: Ideas to Published</option>
          {!!templates.data?.length && (
            <optgroup label="Saved in this workspace">
              {templates.data.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.columns} columns, {t.tasks} tasks)
                </option>
              ))}
            </optgroup>
          )}
        </Select>
      </Field>
      {saved?.canDelete && (
        <button
          type="button"
          className="text-xs text-danger underline"
          onClick={() =>
            void api(`/w/${ws}/templates/${saved.id}`, { method: "DELETE" })
              .then(() => (setTemplate("kanban"), templates.refetch()))
              .catch((err) => setError(errorText(err)))
          }
        >
          Delete this template
        </button>
      )}
      <Field label="Description (optional)">
        <textarea name="description" className="input" rows={2} maxLength={4000} />
      </Field>
      <label className="row">
        <input type="checkbox" name="private" /> Private project
      </label>
      <Button type="submit" variant="primary" busy={busy}>
        Create project
      </Button>
    </form>
  );
}
