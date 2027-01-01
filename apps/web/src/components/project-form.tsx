"use client";
import { useQueryClient } from "@tanstack/react-query";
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
              template: f.get("template"),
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
        <Select name="template" defaultValue="kanban">
          <option value="kanban">Simple board: To do, In progress, Done</option>
          <option value="software">Software: Backlog to Review to Done</option>
          <option value="marketing">Content: Ideas to Published</option>
        </Select>
      </Field>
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
