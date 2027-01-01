import { createServer } from "node:http";
import { createApp } from "./app";
import { db, log } from "./lib/core";
import { env } from "./lib/env";
import { flushOutbox } from "./lib/events";
import { runJobs } from "./lib/jobs";
import { runSchedule } from "./modules/scheduler";
import { attachCollaboration } from "./realtime/collab";
import { attachSocket } from "./realtime/socket";

const server = createServer(createApp());
const socket = attachSocket(server);
const collab = attachCollaboration(server);

let working = false;
const worker = setInterval(async () => {
  if (working) return;
  working = true;
  try {
    await flushOutbox(); // catches events from jobs and from before a restart
    await runJobs();
    await flushOutbox();
  } catch (err) {
    log.error({ err }, "worker tick failed");
  } finally {
    working = false;
  }
}, 700);
const schedule = () => void runSchedule().catch((err) => log.error({ err }, "scheduler failed"));
const scheduler = setInterval(schedule, 10 * 60_000);
setTimeout(schedule, 5000);

const port = env.PORT ?? env.API_PORT;
server.listen(port, () => log.info(`API listening on :${port}`));

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info({ signal }, "shutting down");
  clearInterval(worker);
  clearInterval(scheduler);
  setTimeout(() => process.exit(1), 10_000).unref();
  await collab.close();
  await socket.close(); // also closes the HTTP server
  await db.$disconnect();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
