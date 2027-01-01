// Runs a real PostgreSQL server from npm-provided binaries, no system install or Docker needed.
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../.data/pg", import.meta.url));
const port = Number(process.env.PGPORT ?? 5433);
const pg = new EmbeddedPostgres({
  databaseDir: dir,
  user: "collab",
  password: "collab",
  port,
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
});

const fresh = !existsSync(`${dir}/PG_VERSION`);
if (fresh) await pg.initialise();
await pg.start();
for (const name of ["collabspace", "collabspace_test"]) {
  await pg.createDatabase(name).catch(() => {}); // already exists
}
console.log(`PostgreSQL ready on localhost:${port} (Ctrl+C to stop)`);
const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
