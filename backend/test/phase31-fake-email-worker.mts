import { appendFile } from "node:fs/promises";
import { EmailOutboxWorker } from "@/modules/notification/email-outbox.mts";
import { pool, prismaUnscoped as prisma } from "@/lib/prisma.mts";

if (process.env.NODE_ENV !== "test" || process.env.BIDMI_TEST_TARGET_KIND !== "DISPOSABLE_POSTGRES_CLUSTER") {
  throw new Error("Phase 31 fake transport requires a disposable test database");
}
const capture = process.env.PHASE31_FAKE_EMAIL_CAPTURE;
if (!capture) throw new Error("PHASE31_FAKE_EMAIL_CAPTURE is required");
const worker = new EmailOutboxWorker(async (message) => {
  await appendFile(capture, `${JSON.stringify(message)}\n`, { encoding: "utf8", mode: 0o600 });
}, { intervalMs: 100, batchSize: 10 });
worker.start();

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await worker.stop();
  await prisma.$disconnect();
  await pool.end();
  process.exit(0);
}
process.once("SIGINT", () => { void stop(); });
process.once("SIGTERM", () => { void stop(); });
