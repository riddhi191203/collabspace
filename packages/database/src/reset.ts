// Development-only reset. Refuses anything that is not a local database.
import { config } from "dotenv";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)), quiet: true });
const url = new URL(process.env.DATABASE_URL ?? "");
if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "postgres"].includes(url.hostname)) {
  console.error(`Refusing to reset non-local database at ${url.hostname}`);
  process.exit(1);
}
execSync("prisma migrate reset --force", { stdio: "inherit" });
