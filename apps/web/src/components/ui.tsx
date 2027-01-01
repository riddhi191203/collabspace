"use client";
import * as D from "radix-ui";
import { AlertTriangle, ChevronsUp, Minus, SignalHigh, SignalLow, SignalMedium, X } from "lucide-react";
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
  variant?: "primary" | "ghost" | "danger";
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
}
export function Menu({
  trigger,
  items,
  align = "end",
}: {
  trigger: ReactNode;
  items: MenuItem[];
  align?: "start" | "end";
}) {
  return (
    <D.DropdownMenu.Root>
      <D.DropdownMenu.Trigger asChild>{trigger}</D.DropdownMenu.Trigger>
      <D.DropdownMenu.Portal>
        <D.DropdownMenu.Content
          align={align}
          sideOffset={4}
          className="anim-pop scroll-thin z-[60] max-h-72 min-w-44 overflow-y-auto rounded-lg border border-line bg-surface p-1"
          style={{ boxShadow: "var(--shadow)" }}
        >
          {items.map((item) => (
            <D.DropdownMenu.Item
              key={item.label}
              onSelect={item.onSelect}
              className={cx(
                "flex cursor-pointer items-center justify-between gap-4 rounded-md px-2.5 py-1.5 text-[13px] outline-none data-highlighted:bg-sunken",
                item.danger && "text-danger",
              )}
            >
              {item.label}
              {item.checked && <span aria-label="selected">✓</span>}
            </D.DropdownMenu.Item>
          ))}
        </D.DropdownMenu.Content>
      </D.DropdownMenu.Portal>
    </D.DropdownMenu.Root>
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
      variant="danger"
      {...rest}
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

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1.5 px-6 py-12">
      <p className="text-[15px] font-semibold">{title}</p>
      <p className="max-w-md text-muted">{body}</p>
      {action && <div className="mt-3">{action}</div>}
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
