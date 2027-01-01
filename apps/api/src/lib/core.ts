import { createDb } from "@collabspace/database";
import { pino } from "pino";
import { env } from "./env";

export const db = createDb(env.DATABASE_URL);
export const log = pino({
  level: env.NODE_ENV === "test" ? "silent" : env.LOG_LEVEL,
  redact: [
    "req.headers.cookie",
    "req.headers.authorization",
    'req.headers["x-csrf-token"]',
    'res.headers["set-cookie"]',
  ],
});
