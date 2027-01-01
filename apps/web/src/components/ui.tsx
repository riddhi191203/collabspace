"use client";
import * as D from "radix-ui";
import { AlertTriangle, Check, ChevronsUp, Minus, SignalHigh, SignalLow, SignalMedium, X } from "lucide-react";
import type { Priority } from "@collabspace/shared";
import {
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { personColor, PRIORITY_LABEL } from "@/lib/format";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "danger" | "quiet-danger";
  icon?: boolean;
  busy?: boolean;
};
export function Button({ variant, icon, busy, className, children, disabled, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx("btn", variant && `btn-${variant}`, icon && "btn-icon", className)}
      disabled={disabled || busy}
      aria-busy={busy}
      {...rest}
    >
      {busy && (
        <span className="size-3 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden />
      )}
      {children}
    </button>
  );
}

export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {error ? (
        <span role="alert" className="mt-1 block text-xs text-danger">
          {error}
        </span>
      ) : (
        hint && <span className="mt-1 block text-xs text-faint">{hint}</span>
      )}
    </label>
  );
}
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => (
  <input className={cx("input", className)} {...p} />
);
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select className={cx("input pr-1", className)} {...p} />
);

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}
export function Dialog({ open, onClose, title, children, wide }: ModalProps) {
  return (
    <D.Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <D.Dialog.Portal>
        <D.Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <D.Dialog.Content
          aria-describedby={undefined}
          className={cx(
            "anim-pop scroll-thin fixed top-[8vh] left-1/2 z-50 max-h-[84vh] w-[calc(100vw-24px)] -translate-x-1/2 overflow-y-auto rounded-xl border border-line bg-surface p-5",
            // On a phone it rises from the bottom, within reach of a thumb.
            "max-sm:top-auto max-sm:bottom-0 max-sm:max-h-[88dvh] max-sm:w-full max-sm:rounded-b-none max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))]",
            wide ? "max-w-2xl" : "max-w-md",
          )}
          style={{ boxShadow: "var(--shadow)" }}
        >
          <div className="mb-4 flex items-start justify-between gap-3">
            <D.Dialog.Title className="text-base font-semibold">{title}</D.Dialog.Title>
            <D.Dialog.Close className="btn btn-ghost btn-icon -mt-1 -mr-1" aria-label="Close">
              <X size={16} />
            </D.Dialog.Close>
          </div>
          {children}
        </D.Dialog.Content>
      </D.Dialog.Portal>
    </D.Dialog.Root>
  );
}

export function Drawer({ open, onClose, title, children, actions }: ModalProps & { actions?: ReactNode }) {
  return (
    <D.Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <D.Dialog.Portal>
        <D.Dialog.Overlay className="fixed inset-0 z-40 bg-black/25" />
        <D.Dialog.Content
          aria-describedby={undefined}
          className="anim-drawer fixed inset-y-0 right-0 z-40 flex w-full max-w-[860px] flex-col border-l border-line bg-surface"
          style={{ boxShadow: "var(--shadow)" }}
        >
          <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-4">
            <D.Dialog.Title className="key">{title}</D.Dialog.Title>
            <div className="row">
              {actions}
              <D.Dialog.Close className="btn btn-ghost btn-icon" aria-label="Close">
                <X size={16} />
              </D.Dialog.Close>
            </div>
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">{children}</div>
        </D.Dialog.Content>
      </D.Dialog.Portal>
    </D.Dialog.Root>
  );
}

export interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  checked?: boolean;
  icon?: ReactNode;
}
export function Menu({
  trigger,
  items,
  align = "end",
  header,
}: {
  trigger: ReactNode;
  items: MenuItem[];
  align?: "start" | "end";
  header?: ReactNode;
}) {
  return (
    <D.DropdownMenu.Root>
      <D.DropdownMenu.Trigger asChild>{trigger}</D.DropdownMenu.Trigger>
      <D.DropdownMenu.Portal>
        <D.DropdownMenu.Content
          align={align}
          sideOffset={4}
          collisionPadding={8}
          className="menu anim-pop scroll-thin z-[60] max-h-80 min-w-48 overflow-y-auto"
        >
          {header && <div className="mb-1 border-b border-line px-2 pt-1 pb-2">{header}</div>}
          {items.map((item) => (
            <D.DropdownMenu.Item
              key={item.label}
              onSelect={item.onSelect}
              className={cx("menu-item", item.danger && "text-danger")}
            >
              {item.icon && (
                <span className={cx("shrink-0", !item.danger && "text-faint")} aria-hidden>
                  {item.icon}
                </span>
              )}
              <span className="flex-1 truncate">{item.label}</span>
              {item.checked && <Check size={14} className="text-accent" role="img" aria-label="selected" />}
            </D.DropdownMenu.Item>
          ))}
        </D.DropdownMenu.Content>
      </D.DropdownMenu.Portal>
    </D.DropdownMenu.Root>
  );
}

/** A small set of exclusive choices, all visible. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** A destructive button that asks once more, inline. */
export function ConfirmButton({
  children,
  onConfirm,
  label = "Confirm",
  ...rest
}: ButtonProps & { onConfirm: () => void; label?: string }) {
  const [armed, setArmed] = useState(false);
  return (
    <Button
      {...rest}
      variant={armed ? "danger" : (rest.variant ?? "danger")}
      onClick={() => {
        if (armed) onConfirm();
        setArmed(!armed);
      }}
      onBlur={() => setArmed(false)}
    >
      {armed ? label : children}
    </Button>
  );
}

export function Avatar({ id, name, size = 22, image }: { id: string; name: string; size?: number; image?: boolean }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <span
      title={name}
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.4, background: personColor(id) }}
    >
      {image ? <img src={`/api/v1/avatars/${id}`} alt={name} width={size} height={size} /> : initials}
    </span>
  );
}

export function PriorityIcon({ priority }: { priority: Priority }) {
  const map = {
    NONE: [Minus, "text-faint"],
    LOW: [SignalLow, "text-muted"],
    MEDIUM: [SignalMedium, "text-muted"],
    HIGH: [SignalHigh, "text-warn"],
    URGENT: [ChevronsUp, "text-danger"],
  } as const;
  const [Icon, color] = map[priority];
  return <Icon size={14} className={cx("shrink-0", color)} role="img" aria-label={PRIORITY_LABEL[priority]} />;
}

export const Dot = ({ color, className }: { color: string; className?: string }) => (
  <span
    className={cx("inline-block size-2.5 shrink-0 rounded-full", className)}
    style={{ background: color }}
    aria-hidden
  />
);

export function Empty({
  title,
  body,
  action,
  icon,
}: {
  title: string;
  body: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center px-6 py-16 text-center">
      {icon && (
        <span className="mb-3 flex size-10 items-center justify-center rounded-lg bg-sunken text-muted" aria-hidden>
          {icon}
        </span>
      )}
      <p className="text-[15px] font-semibold">{title}</p>
      <p className="mt-1 text-muted text-balance">{body}</p>
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-2 px-6 py-12">
      <AlertTriangle className="text-danger" size={20} />
      <p className="font-medium">{error instanceof Error ? error.message : "This page could not load"}</p>
      {retry && <Button onClick={retry}>Try again</Button>}
    </div>
  );
}
export function Skeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 p-6" aria-label="Loading" role="status">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton h-8" style={{ width: `${92 - (i % 3) * 14}%` }} />
      ))}
    </div>
  );
}
export function Page({
  title,
  actions,
  children,
  sub,
}: {
  title: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  sub?: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2 sm:px-6">
        <div className="min-w-0">
          <h1 className="truncate text-[17px] font-semibold tracking-tight">{title}</h1>
          {sub && <p className="truncate text-xs text-muted">{sub}</p>}
        </div>
        <div className="row flex-wrap">{actions}</div>
      </header>
      <div className="scroll-thin min-h-0 flex-1 overflow-auto">{children}</div>
    </div>
  );
}
