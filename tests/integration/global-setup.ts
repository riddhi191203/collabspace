import { execSync } from "node:child_process";

export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgresql://collab:collab@localhost:5433/collabspace_test";
  // The suite wipes this database, so insist on a dedicated test one.
  if (!new URL(url).pathname.endsWith("_test"))
    throw new Error("TEST_DATABASE_URL must point at a database ending in _test");
  execSync("pnpm --filter @collabspace/database exec prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });
}
