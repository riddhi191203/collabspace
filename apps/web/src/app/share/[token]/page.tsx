"use client";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { Logo } from "@/components/logo";
import { Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { shortDate } from "@/lib/format";

interface Roadmap {
  name: string;
  description: string | null;
  columns: { name: string; tasks: { title: string; priority: string | null; dueDate: string | null }[] }[];
  milestones: { name: string; dueDate: string; done: boolean }[];
}

export default function SharedRoadmap() {
  const { token } = useParams<{ token: string }>();
  const q = useQuery({
    queryKey: ["share", token],
    queryFn: () => api<Roadmap>(`/public/roadmap/${encodeURIComponent(token)}`),
    retry: false,
  });
  if (q.isPending) return <Skeleton />;
  if (!q.data)
    return (
      <main className="p-10">
        <h1 className="text-xl font-semibold">This shared page is not available</h1>
        <p className="text-muted">The link may have expired or been revoked.</p>
      </main>
    );
  const r = q.data;
  return (
    <main className="mx-auto max-w-6xl px-5 py-8">
      <p className="text-xs text-muted">Read-only roadmap</p>
      <h1 className="font-display text-4xl font-bold tracking-tight">{r.name}</h1>
      {r.description && <p className="mt-2 max-w-2xl text-muted">{r.description}</p>}
      {r.milestones.length > 0 && (
        <ul className="mt-5 flex flex-wrap gap-2" aria-label="Milestones">
          {r.milestones.map((m) => (
            <li key={m.name} className="chip">
              ◆ {m.name} · {shortDate(m.dueDate)} {m.done && "✓"}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-6 flex gap-3 overflow-x-auto pb-4">
        {r.columns.map((c, i) => (
          <section key={i} className="w-64 shrink-0 rounded-[10px] bg-sunken p-2">
            <h2 className="mb-2 px-1 text-[13px] font-semibold">
              {c.name} <span className="key">{c.tasks.length}</span>
            </h2>
            <ul className="space-y-1.5">
              {c.tasks.map((t, j) => (
                <li key={j} className="panel p-2.5">
                  <p className="text-[13px] font-medium">{t.title}</p>
                  {(t.dueDate || (t.priority && t.priority !== "NONE")) && (
                    <p className="mt-1 text-xs text-muted">
                      {[t.priority !== "NONE" && t.priority?.toLowerCase(), t.dueDate && `due ${shortDate(t.dueDate)}`]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <footer className="mt-8">
        <a href="/">
          <Logo size={18} />
        </a>
      </footer>
    </main>
  );
}
