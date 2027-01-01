"use client";
import { loginSchema, passwordSchema, registerSchema } from "@collabspace/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { useForm } from "react-hook-form";
import { api, ApiError, errorText, setCsrf } from "@/lib/api";
import type { Me } from "@/lib/types";
import { Button, Field, Input } from "./ui";

/** Only same-site paths, so a crafted link cannot send people elsewhere after signing in. */
const safeNext = (next: string | null) => (next && /^\/(?![/\\])/.test(next) ? next : "/app");

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <span className="relative block">
      <Input {...props} type={show ? "text" : "password"} className="h-10! pr-10" />
      <button
        type="button"
        className="absolute inset-y-0 right-0 px-3 text-faint"
        onClick={() => setShow(!show)}
        aria-label={show ? "Hide password" : "Show password"}
        aria-pressed={show}
      >
        {show ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </span>
  );
}

function Checklist({ value }: { value: string }) {
  const rules: [string, boolean][] = [
    ["10 characters or more", value.length >= 10],
    ["Upper and lower case", /[a-z]/.test(value) && /[A-Z]/.test(value)],
    ["A number", /[0-9]/.test(value)],
  ];
  return (
    <ul className="space-y-0.5 text-xs">
      {rules.map(([label, ok]) => (
        <li key={label} className={ok ? "text-ok" : "text-faint"}>
          <Check size={11} className="mr-1 inline" aria-hidden />
          {label}
          <span className="sr-only">{ok ? " met" : " not met"}</span>
        </li>
      ))}
    </ul>
  );
}

const Alert = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
    {children}
  </p>
);
const Title = ({ children, sub }: { children: string; sub?: React.ReactNode }) => (
  <div className="mb-6">
    <h1 className="font-display text-3xl font-bold tracking-tight">{children}</h1>
    {sub && <p className="mt-1 text-muted">{sub}</p>}
  </div>
);

export function LoginForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [error, setError] = useState("");
  const [unverified, setUnverified] = useState(false);
  const form = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: "", password: "" } });
  const { errors, isSubmitting } = form.formState;
  const submit = form.handleSubmit(async (values) => {
    setError("");
    try {
      await api("/auth/login", { method: "POST", body: values });
      router.replace(next);
    } catch (e) {
      setUnverified(e instanceof ApiError && e.code === "EMAIL_NOT_VERIFIED");
      setError(errorText(e));
    }
  });
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Title
        sub={
          <>
            New here?{" "}
            <Link className="text-accent underline" href={`/register?next=${encodeURIComponent(next)}`}>
              Create an account
            </Link>
          </>
        }
      >
        Sign in
      </Title>
      {error && <Alert>{error}</Alert>}
      {unverified && (
        <Button
          onClick={() =>
            void api("/auth/resend-verification", { method: "POST", body: { email: form.getValues("email") } }).then(
              () => setError("A new confirmation link is on its way."),
            )
          }
        >
          Resend confirmation email
        </Button>
      )}
      <Field label="Email" error={errors.email?.message}>
        <Input type="email" autoComplete="email" className="h-10!" {...form.register("email")} />
      </Field>
      <Field label="Password" error={errors.password?.message}>
        <PasswordInput autoComplete="current-password" {...form.register("password")} />
      </Field>
      <Button type="submit" variant="primary" className="btn-lg w-full" busy={isSubmitting}>
        Sign in
      </Button>
      <Link className="block text-center text-[13px] text-muted underline" href="/forgot-password">
        Forgot your password?
      </Link>
    </form>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");
  const form = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: "", email: "", password: "" },
    mode: "onTouched",
  });
  const { errors, isSubmitting } = form.formState;
  const submit = form.handleSubmit(async (values) => {
    setError("");
    try {
      const r = await api<{ verificationRequired: boolean }>("/auth/register", { method: "POST", body: values });
      if (r.verificationRequired) return setSent(values.email);
      await api("/auth/login", { method: "POST", body: { email: values.email, password: values.password } });
      router.replace(next === "/app" ? "/onboarding" : next);
    } catch (e) {
      setError(errorText(e));
    }
  });
  if (sent)
    return (
      <div>
        <Title sub={`We sent a confirmation link to ${sent}. It works once and expires in 24 hours.`}>
          Check your email
        </Title>
        <Link className="btn" href="/login">
          Back to sign in
        </Link>
      </div>
    );
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Title
        sub={
          <>
            Already have one?{" "}
            <Link className="text-accent underline" href={`/login?next=${encodeURIComponent(next)}`}>
              Sign in
            </Link>
          </>
        }
      >
        Create your account
      </Title>
      {error && <Alert>{error}</Alert>}
      <Field label="Name" error={errors.name?.message}>
        <Input autoComplete="name" className="h-10!" {...form.register("name")} />
      </Field>
      <Field label="Work email" error={errors.email?.message}>
        <Input type="email" autoComplete="email" className="h-10!" {...form.register("email")} />
      </Field>
      <Field label="Password" error={errors.password?.message}>
        <PasswordInput autoComplete="new-password" {...form.register("password")} />
      </Field>
      <Checklist value={form.watch("password")} />
      <Button type="submit" variant="primary" className="btn-lg w-full" busy={isSubmitting}>
        Create account
      </Button>
    </form>
  );
}

export function ForgotForm() {
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  return done ? (
    <div>
      <Title sub="If that address has an account, a reset link is on its way. It expires in one hour.">
        Check your email
      </Title>
      <Link className="btn" href="/login">
        Back to sign in
      </Link>
    </div>
  ) : (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void api("/auth/forgot-password", {
          method: "POST",
          body: { email: new FormData(e.currentTarget).get("email") },
        })
          .then(() => setDone(true))
          .catch((err) => setError(errorText(err)));
      }}
    >
      <Title sub="Enter your email and we will send a link.">Reset your password</Title>
      {error && <Alert>{error}</Alert>}
      <Field label="Email">
        <Input type="email" name="email" required autoComplete="email" className="h-10!" />
      </Field>
      <Button type="submit" variant="primary" className="btn-lg w-full">
        Send reset link
      </Button>
    </form>
  );
}

export function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  if (done)
    return (
      <div>
        <Title sub="All other sessions were signed out.">Password changed</Title>
        <Link className="btn btn-primary" href="/login">
          Sign in
        </Link>
      </div>
    );
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const check = passwordSchema.safeParse(password);
        if (!check.success) return setError(check.error.issues[0]!.message);
        void api("/auth/reset-password", { method: "POST", body: { token, password } })
          .then(() => setDone(true))
          .catch((err) => setError(errorText(err)));
      }}
    >
      <Title>Choose a new password</Title>
      {error && <Alert>{error}</Alert>}
      <Field label="New password">
        <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      </Field>
      <Checklist value={password} />
      <Button type="submit" variant="primary" className="btn-lg w-full">
        Change password
      </Button>
    </form>
  );
}

export function VerifyEmail() {
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<"working" | "done" | string>("working");
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return; // the token is single-use
    ran.current = true;
    api("/auth/verify-email", { method: "POST", body: { token } }).then(
      () => setState("done"),
      (e) => setState(errorText(e)),
    );
  }, [token]);
  return (
    <div role="status">
      <Title sub={state === "working" ? "One moment." : state === "done" ? "You can sign in now." : state}>
        {state === "working"
          ? "Confirming your email"
          : state === "done"
            ? "Email confirmed"
            : "That link did not work"}
      </Title>
      <Link className="btn btn-primary" href="/login">
        Go to sign in
      </Link>
    </div>
  );
}

export function AcceptInvite() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const [invite, setInvite] = useState<{ workspace: string; email: string; role: string } | null>(null);
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState("");
  useEffect(() => {
    api<NonNullable<typeof invite>>("/invitations/preview", { method: "POST", body: { token } }).then(setInvite, (e) =>
      setError(errorText(e)),
    );
    api<Me>("/auth/me").then(
      (m) => (setCsrf(m.csrfToken), setMe(m)),
      () => setMe(null),
    );
  }, [token]);
  if (error)
    return (
      <div>
        <Title sub="It may have expired, been revoked or already been used.">Invitation unavailable</Title>
        <Alert>{error}</Alert>
      </div>
    );
  if (!invite || me === undefined) return <p>Loading invitation…</p>;
  const next = encodeURIComponent(`/invite?token=${token}`);
  return (
    <div className="space-y-4">
      <Title
        sub={`You were invited as a ${invite.role.toLowerCase()} with ${invite.email}.`}
      >{`Join ${invite.workspace}`}</Title>
      {!me ? (
        <div className="row">
          <Link className="btn btn-primary btn-lg" href={`/register?next=${next}`}>
            Create account
          </Link>
          <Link className="btn btn-lg" href={`/login?next=${next}`}>
            Sign in
          </Link>
        </div>
      ) : me.user.email !== invite.email ? (
        <Alert>
          You are signed in as {me.user.email}. Sign out and use {invite.email}.
        </Alert>
      ) : (
        <Button
          variant="primary"
          className="btn-lg"
          onClick={() =>
            void api<{ workspaceId: string }>("/invitations/accept", { method: "POST", body: { token } })
              .then((r) => router.replace(`/w/${r.workspaceId}`))
              .catch((e) => setError(errorText(e)))
          }
        >
          Accept invitation
        </Button>
      )}
    </div>
  );
}
