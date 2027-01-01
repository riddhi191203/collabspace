import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { env } from "./env";
import { AppError } from "./errors";

/**
 * Behind a hosting proxy many visitors can share one address, so the strict limit is per address
 * and account; a looser per-address ceiling still slows someone trying many accounts.
 */
export const limiter = (limit: number, byAccount = true) =>
  rateLimit({
    windowMs: 15 * 60_000,
    limit,
    keyGenerator: (req) => {
      const address = ipKeyGenerator(req.ip ?? "unknown");
      const email = (req.body as { email?: unknown } | undefined)?.email;
      return byAccount && typeof email === "string" ? `${address}|${email.trim().toLowerCase()}` : address;
    },
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: () => env.NODE_ENV === "test" && !process.env.TEST_RATE_LIMIT,
    handler: () => {
      throw new AppError(429, "RATE_LIMITED", "Too many attempts. Wait a few minutes and try again.");
    },
  });
