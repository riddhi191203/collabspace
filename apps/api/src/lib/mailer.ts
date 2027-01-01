import nodemailer from "nodemailer";
import { log } from "./core";
import { env } from "./env";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}
/** Filled only by the `memory` driver, so tests can read tokens and never send real email. */
export const outbox: Mail[] = [];

const smtp =
  env.MAIL_DRIVER === "smtp"
    ? nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465,
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? "" } : undefined,
      })
    : null;

/** Splits `Name <address>` (or a bare address) into the parts Brevo expects. */
function sender(from: string) {
  const match = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from);
  return match
    ? { name: match[1] || "CollabSpace", email: match[2]!.trim() }
    : { name: "CollabSpace", email: from.trim() };
}

/** HTTP APIs rather than SMTP, because some free hosts block the SMTP ports. */
async function post(url: string, headers: Record<string, string>, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Email provider rejected the message (${res.status})`);
}

export async function sendMail(mail: Mail): Promise<void> {
  if (mail.to.endsWith("@demo.collabspace.local")) return; // demo accounts never send
  if (env.MAIL_DRIVER === "memory") return void outbox.push(mail);
  if (env.MAIL_DRIVER === "console")
    return void log.info({ to: mail.to, subject: mail.subject }, `[email]\n${mail.text}`);
  if (smtp) return void (await smtp.sendMail({ from: env.MAIL_FROM, ...mail }));
  if (env.MAIL_DRIVER === "brevo")
    return post(
      "https://api.brevo.com/v3/smtp/email",
      { "api-key": env.BREVO_API_KEY! },
      { sender: sender(env.MAIL_FROM), to: [{ email: mail.to }], subject: mail.subject, textContent: mail.text },
    );
  await post(
    "https://api.resend.com/emails",
    { authorization: `Bearer ${env.RESEND_API_KEY}` },
    { from: env.MAIL_FROM, ...mail },
  );
}
