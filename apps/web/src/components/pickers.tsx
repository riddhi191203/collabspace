"use client";
import { PRIORITIES, type Priority } from "@collabspace/shared";
import { Check, UserPlus } from "lucide-react";
import * as D from "radix-ui";
import { PRIORITY_LABEL } from "@/lib/format";
import { useMemberMap, useMembers } from "@/lib/queries";
import { Avatar, Select } from "./ui";

export const PrioritySelect = ({
  value,
  onChange,
  ...p
}: {
  value: Priority;
  onChange: (p: Priority) => void;
  disabled?: boolean;
  "aria-label"?: string;
  className?: string;
}) => (
  <Select value={value} onChange={(e) => onChange(e.target.value as Priority)} aria-label="Priority" {...p}>
    {PRIORITIES.map((x) => (
      <option key={x} value={x}>
        {PRIORITY_LABEL[x]}
      </option>
    ))}
  </Select>
);

export function AvatarStack({ ids, size = 20 }: { ids: string[]; size?: number }) {
  const members = useMemberMap();
  return (
    <span className="inline-flex -space-x-1">
      {ids.slice(0, 3).map((id) => (
        <span key={id} className="rounded-full ring-1 ring-surface">
          <Avatar id={id} name={members.get(id)?.name ?? "Member"} size={size} image={members.get(id)?.hasAvatar} />
        </span>
      ))}
      {ids.length > 3 && <span className="key pl-2">+{ids.length - 3}</span>}
    </span>
  );
}

/** Multi-select popover used for assignees and labels. */
export function MultiPicker({
  label,
  options,
  selected,
  onChange,
  disabled,
  children,
}: {
  label: string;
  options: { id: string; name: string; color?: string }[];
  selected: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <D.Popover.Root>
      <D.Popover.Trigger asChild>
        <button className="input row text-left" disabled={disabled}>
          <span className="sr-only">{label}: </span>
          {children}
        </button>
      </D.Popover.Trigger>
      <D.Popover.Portal>
        <D.Popover.Content
          align="start"
          sideOffset={4}
          className="anim-pop scroll-thin z-[60] max-h-64 w-56 overflow-y-auto rounded-lg border border-line bg-surface p-1"
          style={{ boxShadow: "var(--shadow)" }}
        >
          {options.length === 0 && <p className="px-2 py-1.5 text-muted">Nothing to choose yet</p>}
          {options.map((o) => {
            const on = selected.includes(o.id);
            return (
              <button
                key={o.id}
                role="menuitemcheckbox"
                aria-checked={on}
                onClick={() => onChange(on ? selected.filter((x) => x !== o.id) : [...selected, o.id])}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-sunken"
              >
                <span className="flex w-4 justify-center">{on && <Check size={13} />}</span>
                {o.color && <span className="size-2.5 rounded-full" style={{ background: o.color }} />}
                <span className="truncate">{o.name}</span>
              </button>
            );
          })}
        </D.Popover.Content>
      </D.Popover.Portal>
    </D.Popover.Root>
  );
}

export function AssigneePicker({
  value,
  onChange,
  disabled,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const members = useMembers();
  const map = useMemberMap();
  return (
    <MultiPicker
      label="Assignees"
      selected={value}
      onChange={onChange}
      disabled={disabled}
      options={(members.data ?? []).map((m) => ({ id: m.userId, name: m.name }))}
    >
      {value.length ? (
        <>
          <AvatarStack ids={value} size={18} />
          <span className="truncate">{value.length === 1 ? map.get(value[0]!)?.name : `${value.length} people`}</span>
        </>
      ) : (
        <span className="row text-faint">
          <UserPlus size={14} /> Assign
        </span>
      )}
    </MultiPicker>
  );
}
