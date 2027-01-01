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

export async function sendMail(mail: Mail): Promise<void> {
  if (mail.to.endsWith("@demo.collabspace.local")) return; // demo accounts never send
  if (env.MAIL_DRIVER === "memory") return void outbox.push(mail);
  if (env.MAIL_DRIVER === "console")
    return void log.info({ to: mail.to, subject: mail.subject }, `[email]\n${mail.text}`);
  if (smtp) return void (await smtp.sendMail({ from: env.MAIL_FROM, ...mail }));
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.MAIL_FROM, ...mail }),
  });
  if (!res.ok) throw new Error(`Email provider rejected the message (${res.status})`);
}
