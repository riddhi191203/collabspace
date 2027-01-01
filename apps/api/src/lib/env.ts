import { config } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const here = path.dirname(fileURLToPath(import.meta.url));
// src/lib (dev) and dist (built) sit at different depths; try both.
export const ROOT = path.resolve(here, path.basename(here) === "dist" ? "../../.." : "../../../..");
config({ path: path.join(ROOT, ".env"), quiet: true });

const bool = z
  .enum(["true", "false"])
  .default("false")
  .transform((v) => v === "true");

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z.url(),
    SESSION_SECRET: z.string().min(32, "SESSION_SECRET needs 32+ characters"),
    ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/i, "ENCRYPTION_KEY must be 64 hex characters"),
    APP_URL: z.url().default("http://localhost:3000"),
    API_PORT: z.coerce.number().default(4000),
    PORT: z.coerce.number().optional(), // set by most hosts
    MAIL_DRIVER: z.enum(["console", "smtp", "resend", "brevo", "memory"]).default("console"),
    MAIL_FROM: z.string().default("CollabSpace <no-reply@localhost>"),
    SMTP_HOST: z.string().default("localhost"),
    SMTP_PORT: z.coerce.number().default(1025),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    RESEND_API_KEY: z.string().optional(),
    BREVO_API_KEY: z.string().optional(),
    STORAGE_DRIVER: z.enum(["local", "supabase"]).default("local"),
    UPLOAD_DIR: z.string().default(".data/uploads"),
    SUPABASE_URL: z.string().optional(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
    SUPABASE_BUCKET: z.string().default("collabspace"),
    GITHUB_CLIENT_ID: z.string().optional(), // with the secret, enables "Continue with GitHub"
    GITHUB_CLIENT_SECRET: z.string().optional(),
    GOOGLE_CLIENT_ID: z.string().optional(), // likewise for "Continue with Google"
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    VAPID_PUBLIC_KEY: z.string().optional(), // both keys enable browser push notifications
    VAPID_PRIVATE_KEY: z.string().optional(),
    AUTO_VERIFY_EMAIL: bool,
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
    LOG_LEVEL: z.string().default("info"),
  })
  .superRefine((e, ctx) => {
    if (e.NODE_ENV === "production" && e.AUTO_VERIFY_EMAIL)
      ctx.addIssue({ code: "custom", message: "AUTO_VERIFY_EMAIL cannot be true in production" });
    if (e.MAIL_DRIVER === "resend" && !e.RESEND_API_KEY)
      ctx.addIssue({ code: "custom", message: "RESEND_API_KEY is required for MAIL_DRIVER=resend" });
    if (e.MAIL_DRIVER === "brevo" && !e.BREVO_API_KEY)
      ctx.addIssue({ code: "custom", message: "BREVO_API_KEY is required for MAIL_DRIVER=brevo" });
    if (e.STORAGE_DRIVER === "supabase" && (!e.SUPABASE_URL || !e.SUPABASE_SERVICE_ROLE_KEY))
      ctx.addIssue({ code: "custom", message: "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required" });
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment:\n" + z.prettifyError(parsed.error));
  process.exit(1);
}
export const env = parsed.data;
export const isProd = env.NODE_ENV === "production";
