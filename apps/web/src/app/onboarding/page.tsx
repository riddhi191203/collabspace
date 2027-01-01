"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/logo";
import { ProjectForm } from "@/components/project-form";
import { Button, cx, Field, Input, Select, Skeleton } from "@/components/ui";
import { api, ApiError, errorText } from "@/lib/api";
import { useMe } from "@/lib/queries";

const STEPS = ["Workspace", "Preferences", "Team", "Project", "Tour"];

export default function Onboarding() {
  const router = useRouter();
  const me = useMe();
  const client = useQueryClient();
  const [step, setStep] = useState(0);
  const [ws, setWs] = useState("");
  const [project, setProject] = useState("");
  const [error, setError] = useState("");
  const [links, setLinks] = useState<{ email: string; url: string }[]>([]);
  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) router.replace("/login?next=/onboarding");
  }, [me.error, router]);
  if (!me.data) return <Skeleton rows={4} />;
  const next = () => (setError(""), setStep((s) => s + 1));
  const attempt = async (fn: () => Promise<void>) => {
    try {
      setError("");
      await fn();
    } catch (e) {
      setError(errorText(e));
    }
  };
  const finish = () => router.replace(`/w/${ws}${project ? `/p/${project}` : ""}`);

  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col px-5 py-8">
      <Logo />
      <ol className="my-8 flex gap-1.5" aria-label="Setup progress">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1" aria-current={i === step ? "step" : undefined}>
            <span className={cx("block h-1 rounded-full", i <= step ? "bg-accent" : "bg-line-strong")} />
            <span className={cx("mt-1 block text-xs", i === step ? "font-semibold" : "text-faint")}>{s}</span>
          </li>
        ))}
      </ol>
      {error && (
        <p role="alert" className="mb-3 rounded-md bg-danger-soft px-3 py-2 text-danger">
          {error}
        </p>
      )}

      {step === 0 && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const name = new FormData(e.currentTarget).get("name");
            void attempt(async () => {
              const r = await api<{ id: string }>("/workspaces", { method: "POST", body: { name } });
              setWs(r.id);
              await client.invalidateQueries({ queryKey: ["me"] });
              next();
            });
          }}
        >
          <h1 className="font-display text-3xl font-bold tracking-tight">Name your workspace</h1>
          <p className="text-muted">Usually your company or team. You can rename it later.</p>
          <Field label="Workspace name">
            <Input name="name" required autoFocus maxLength={120} className="h-10!" />
          </Field>
          <div className="row">
            <Button type="submit" variant="primary" className="btn-lg">
              Create workspace
            </Button>
            {me.data.workspaces.length > 0 && (
              <Button variant="ghost" onClick={() => router.replace("/app")}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      )}

      {step === 1 && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void attempt(async () => {
              await api(`/w/${ws}/settings`, {
                method: "PATCH",
                body: { accent: f.get("accent"), weeklyCapacityHours: Number(f.get("hours")) },
              });
              next();
            });
          }}
        >
          <h1 className="font-display text-3xl font-bold tracking-tight">Set the basics</h1>
          <Field label="Workspace colour">
            <Input type="color" name="accent" defaultValue="#2745d6" className="w-24! h-10!" />
          </Field>
          <Field label="Hours a person can plan per week" hint="Used to show who is over-booked">
            <Input type="number" name="hours" min={1} max={168} defaultValue={40} className="w-32! h-10!" />
          </Field>
          <div className="row">
            <Button type="submit" variant="primary" className="btn-lg">
              Continue
            </Button>
            <Button variant="ghost" onClick={next}>
              Skip
            </Button>
          </div>
        </form>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <h1 className="font-display text-3xl font-bold tracking-tight">Invite your team</h1>
          <p className="text-muted">Optional. CollabSpace works fine on your own.</p>
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const f = new FormData(form);
              const email = String(f.get("email"));
              void attempt(async () => {
                const r = await api<{ url: string }>(`/w/${ws}/invitations`, {
                  method: "POST",
                  body: { email, role: f.get("role") },
                });
                setLinks((l) => [...l, { email, url: r.url }]);
                form.reset();
              });
            }}
          >
            <div className="flex-1">
              <Field label="Email">
                <Input type="email" name="email" required />
              </Field>
            </div>
            <div className="w-32">
              <Field label="Role">
                <Select name="role">
                  <option value="MEMBER">member</option>
                  <option value="ADMIN">admin</option>
                  <option value="GUEST">guest</option>
                </Select>
              </Field>
            </div>
            <Button type="submit">Invite</Button>
          </form>
          {links.map((l) => (
            <p key={l.email} className="text-xs">
              <Check size={12} className="mr-1 inline text-ok" />
              {l.email}{" "}
              <button className="text-accent underline" onClick={() => void navigator.clipboard.writeText(l.url)}>
                Copy invite link
              </button>
            </p>
          ))}
          <Button variant="primary" className="btn-lg" onClick={next}>
            {links.length ? "Continue" : "Skip for now"}
          </Button>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <h1 className="font-display text-3xl font-bold tracking-tight">Start your first project</h1>
          <p className="text-muted">Pick a template for the board columns. You can change them later.</p>
          <ProjectForm ws={ws} onCreated={(id) => (setProject(id), next())} />
          <Button variant="ghost" onClick={next}>
            Skip
          </Button>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-4">
          <h1 className="font-display text-3xl font-bold tracking-tight">Three things worth knowing</h1>
          <dl className="space-y-3">
            {[
              ["Press Ctrl K (or ⌘K)", "Search everything and run commands from anywhere."],
              ["Open any card", "Add people, dates, subtasks and what it is blocked by."],
              ["Switch views", "Board, list, calendar, timeline and dependency graph show the same tasks."],
            ].map(([term, text]) => (
              <div key={term} className="panel p-3">
                <dt className="font-semibold">{term}</dt>
                <dd className="text-muted">{text}</dd>
              </div>
            ))}
          </dl>
          <Button variant="primary" className="btn-lg" onClick={finish}>
            Open CollabSpace
          </Button>
        </div>
      )}
    </div>
  );
}
