"use client";
import type { FieldValue } from "@collabspace/shared";
import { shortDate } from "@/lib/format";
import type { CustomField } from "@/lib/types";
import { Input, Select } from "./ui";

export function showField(field: CustomField, value: FieldValue | undefined) {
  if (value === undefined) return "";
  if (field.type === "CHECKBOX") return value ? "Yes" : "No";
  return field.type === "DATE" ? shortDate(String(value)) : String(value);
}

export function FieldInput({
  field,
  value,
  disabled,
  onChange,
}: {
  field: CustomField;
  value: FieldValue | undefined;
  disabled: boolean;
  onChange: (value: FieldValue | null) => void;
}) {
  const label = { "aria-label": field.name, disabled };
  if (field.type === "CHECKBOX")
    return <input type="checkbox" {...label} checked={value === true} onChange={(e) => onChange(e.target.checked)} />;
  if (field.type === "SELECT")
    return (
      <Select {...label} value={String(value ?? "")} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Not set</option>
        {field.options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </Select>
    );
  if (field.type === "DATE")
    return (
      <Input {...label} type="date" value={String(value ?? "")} onChange={(e) => onChange(e.target.value || null)} />
    );
  const number = field.type === "NUMBER";
  return (
    <Input
      {...label}
      // Saved on leaving the box, so typing does not write a version per letter.
      key={String(value ?? "")}
      type={number ? "number" : "text"}
      maxLength={500}
      defaultValue={String(value ?? "")}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      onBlur={(e) => {
        const text = e.target.value.trim();
        const next = text === "" ? null : number ? Number(text) : text;
        if (next !== (value ?? null)) onChange(next);
      }}
    />
  );
}
