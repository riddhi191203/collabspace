"use client";
import { FIELD_TYPES, type FieldType } from "@collabspace/shared";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/queries";
import type { ProjectDetail } from "@/lib/types";
import { Button, ConfirmButton, Field, Input, Select } from "../ui";

const TYPE_LABEL: Record<FieldType, string> = {
  TEXT: "Text",
  NUMBER: "Number",
  DATE: "Date",
  SELECT: "Choice from a list",
  CHECKBOX: "Checkbox",
};

export function FieldsSettings({ project }: { project: ProjectDetail }) {
  const [type, setType] = useState<FieldType>("TEXT");
  const add = useAction((body: object, ws) => api(`/w/${ws}/projects/${project.id}/fields`, { method: "POST", body }), {
    success: "Field added",
  });
  const remove = useAction(
    (id: string, ws) => api(`/w/${ws}/projects/${project.id}/fields/${id}`, { method: "DELETE" }),
    { success: "Field removed" },
  );
  return (
    <section className="border-b border-line pb-6">
      <h2 className="mb-1 font-semibold">Custom fields</h2>
      <p className="mb-2 text-xs text-muted">Extra properties on every task in this project.</p>
      {(project.fields ?? []).map((f) => (
        <div key={f.id} className="row py-1 text-[13px]">
          <span className="min-w-0 flex-1 truncate">
            {f.name}
            <span className="ml-2 text-xs text-muted">
              {TYPE_LABEL[f.type]}
              {f.options.length > 0 && `: ${f.options.join(", ")}`}
            </span>
          </span>
          <ConfirmButton label="Remove field and its values?" onConfirm={() => remove.mutate(f.id)}>
            <Trash2 size={13} aria-hidden />
            <span className="sr-only">Remove {f.name}</span>
          </ConfirmButton>
        </div>
      ))}
      <form
        className="mt-2 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          const options = String(f.get("options") ?? "")
            .split(",")
            .map((o) => o.trim())
            .filter(Boolean);
          add.mutate({ name: f.get("name"), type, options }, { onSuccess: () => form.reset() });
        }}
      >
        <div className="w-48">
          <Field label="Field name">
            <Input name="name" required maxLength={40} />
          </Field>
        </div>
        <div className="w-44">
          <Field label="Type">
            <Select value={type} onChange={(e) => setType(e.target.value as FieldType)}>
              {FIELD_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {type === "SELECT" && (
          <div className="w-64">
            <Field label="Choices, separated by commas">
              <Input name="options" required />
            </Field>
          </div>
        )}
        <Button type="submit" busy={add.isPending}>
          Add field
        </Button>
      </form>
    </section>
  );
}

export function SaveTemplate({ project }: { project: ProjectDetail }) {
  const save = useAction(
    (body: object, ws) => api(`/w/${ws}/projects/${project.id}/template`, { method: "POST", body }),
    { success: "Template saved. Pick it when you create a project." },
  );
  return (
    <section className="border-b border-line pb-6">
      <h2 className="mb-1 font-semibold">Save as a template</h2>
      <p className="mb-2 text-xs text-muted">
        Keeps the columns and custom fields, and optionally up to 100 tasks without their dates or people.
      </p>
      <form
        className="flex flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          save.mutate({ name: f.get("name"), includeTasks: f.get("tasks") === "on" });
        }}
      >
        <Input
          name="name"
          aria-label="Template name"
          defaultValue={project.name}
          required
          maxLength={120}
          className="w-64!"
        />
        <label className="row text-[13px]">
          <input type="checkbox" name="tasks" /> Include tasks
        </label>
        <Button type="submit" busy={save.isPending}>
          Save template
        </Button>
      </form>
    </section>
  );
}
