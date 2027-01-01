import argon2 from "argon2";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "./env";

export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
export const hashPassword = (p: string) =>
  argon2.hash(p, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
export const verifyPassword = (hash: string, p: string) => argon2.verify(hash, p).catch(() => false);

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export const hmac = (secret: string, data: string | Buffer) => createHmac("sha256", secret).update(data).digest("hex");

/** Short-lived signed ticket that lets a WebSocket prove which session it belongs to. */
export function signTicket(sessionId: string, ttlMs = 60_000) {
  const payload = `${sessionId}.${Date.now() + ttlMs}`;
  return `${payload}.${hmac(env.SESSION_SECRET, payload)}`;
}
export function readTicket(ticket: string): string | null {
  const [sessionId, expires, signature] = ticket.split(".");
  if (!sessionId || !expires || !signature) return null;
  if (!safeEqual(signature, hmac(env.SESSION_SECRET, `${sessionId}.${expires}`))) return null;
  return Number(expires) > Date.now() ? sessionId : null;
}

const key = Buffer.from(env.ENCRYPTION_KEY, "hex");
export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}
export function decrypt(payload: string) {
  const raw = Buffer.from(payload, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}
