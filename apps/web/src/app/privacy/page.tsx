import Link from "next/link";
import { Logo } from "@/components/logo";

export const metadata = { title: "Privacy" };

const ISSUES = "https://github.com/riddhi191203/collabspace/issues";

const SECTIONS: [string, string[]][] = [
  [
    "What is stored",
    [
      "Your name, email address and a hash of your password. The password itself is never stored.",
      "What you and your teams create: projects, tasks, comments, messages, documents and uploaded files.",
      "For signed-in devices and security: the browser's description of itself, sign-in sessions, and the IP address on security-related actions.",
      "If you turn on browser notifications, the address your browser gives for delivering them.",
    ],
  ],
  [
    "Signing in with Google or GitHub",
    [
      "CollabSpace receives your name, your verified email address and an account identifier. It uses them only to create your account and sign you in.",
      "It does not read your mail, files, contacts or repositories, and it does not keep the access token.",
      "You can disconnect either one under Settings, Account.",
    ],
  ],
  [
    "Cookies and storage in your browser",
    [
      "One cookie keeps you signed in, and a short-lived one protects Google or GitHub sign-in while it is in progress.",
      "Your browser also keeps preferences and a copy of recently opened work, so it can be read offline. Signing out clears that copy.",
      "There are no advertising or analytics trackers.",
    ],
  ],
  [
    "Who processes it",
    [
      "Vercel serves the web app, Render runs the server, Neon holds the database and Brevo sends email. Files may be stored with Supabase.",
      "Browser notifications pass, encrypted, through your browser maker's push service.",
      "If a workspace links a GitHub repository, GitHub sends that repository's events to CollabSpace.",
      "Your information is not sold, and not shared for advertising.",
    ],
  ],
  [
    "Who can see your content",
    [
      "People in your workspace, according to their role and each project's access.",
      "Anyone with a public roadmap link sees only the fields its creator chose.",
      "The demo workspace is shared with every visitor, so do not enter anything private there.",
    ],
  ],
  [
    "Deleting your account",
    [
      "Under Settings, Account, choose Delete account. Transfer or delete any workspace you own first.",
      "This removes your profile and sign-ins. Comments and other work you added stay in their workspaces, without your name, and security records keep an internal identifier.",
      "Copies may remain in the database provider's backups for a short time.",
    ],
  ],
];

export default function Page() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-8">
      <Link href="/" aria-label="CollabSpace home">
        <Logo />
      </Link>
      <h1 className="mt-8 font-display text-4xl font-bold tracking-tight">Privacy</h1>
      <p className="mt-3 text-muted">
        CollabSpace is a portfolio project, not a commercial service. This says what it keeps about you and why. Last
        updated 1 January 2027.
      </p>
      {SECTIONS.map(([title, items]) => (
        <section key={title} className="mt-8 border-t border-line pt-5">
          <h2 className="text-lg font-semibold">{title}</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            {items.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </section>
      ))}
      <section className="mt-8 border-t border-line pt-5">
        <h2 className="text-lg font-semibold">Questions or requests</h2>
        <p className="mt-2">
          Open an issue at{" "}
          <a className="text-accent underline" href={ISSUES}>
            the project&apos;s GitHub page
          </a>
          . Issues are public, so leave personal details out and ask to be contacted.
        </p>
      </section>
    </main>
  );
}
