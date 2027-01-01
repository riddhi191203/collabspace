import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";

const Cursor = ({ color, name, style }: { color: string; name: string; style: React.CSSProperties }) => (
  <span className="absolute" style={style} aria-hidden>
    <svg width="18" height="18" viewBox="0 0 18 18">
      <path d="M1 1l15 5.5-6.5 2.5L7 15z" fill={color} />
    </svg>
    <span className="ml-3 rounded px-1.5 py-0.5 text-[11px] font-semibold text-white" style={{ background: color }}>
      {name}
    </span>
  </span>
);

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col p-6 sm:p-10">
        <Link href="/" aria-label="CollabSpace home">
          <Logo />
        </Link>
        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">{children}</main>
      </div>
      <aside className="relative hidden overflow-hidden border-l border-line bg-sunken p-12 lg:flex lg:flex-col lg:justify-center">
        <p className="max-w-md font-display text-4xl leading-tight font-bold tracking-tight">
          See who is on it, while they are on it.
        </p>
        <p className="mt-3 max-w-md text-muted">
          Boards, documents and messages update live, so the plan on your screen is the plan everyone else sees.
        </p>
        <div className="relative mt-10 max-w-md space-y-2" aria-hidden>
          {[
            ["ENG-14", "Ship passwordless invite flow", "#17724a"],
            ["ENG-15", "Load test the sync endpoint", "#d97706"],
            ["ENG-16", "Write the migration runbook", "#737a8c"],
          ].map(([key, title, color], i) => (
            <div key={key} className="panel flex items-center gap-3 p-3" style={{ marginLeft: i * 18 }}>
              <span className="size-2.5 rounded-full" style={{ background: color }} />
              <span className="key">{key}</span>
              <span className="text-[13px] font-medium">{title}</span>
            </div>
          ))}
          <Cursor color="#c2410c" name="Priya" style={{ right: 10, top: 18 }} />
          <Cursor color="#0f766e" name="Jonas" style={{ left: 120, bottom: -18 }} />
        </div>
        <p className="mt-10 text-xs text-faint">Illustration with sample data</p>
      </aside>
    </div>
  );
}
