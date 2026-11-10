import { createServer } from "node:http";
import { prismaUnscoped, shutdownDb } from "@/lib/prisma.mts";
import { EmailOutboxWorker } from "@/modules/notification/email-outbox.mts";
import { readEmailOutboxWorkerConfig } from "@/modules/notification/email-outbox-worker-config.mts";
import { createEmailOutboxTransport } from "@/modules/notification/email-outbox-transport.mts";

const config = readEmailOutboxWorkerConfig();
if (!config.enabled) {
  console.error("[email-outbox] Worker is disabled; set the explicit SMTP rotation approval and enablement flags to run it.");
  process.exit(1);
}

const [{ default: MailService }] = await Promise.all([import("@/utils/mailer.mts")]);
await prismaUnscoped.$connect();
await MailService.verifyConnectionOrThrow();

const worker = new EmailOutboxWorker(createEmailOutboxTransport(MailService), {
  intervalMs: config.intervalMs,
  batchSize: config.batchSize,
  onBatch: (totals) => console.info("[email-outbox] batch complete", totals),
  onError: (category) => console.error("[email-outbox] batch failed", { category }),
});

const healthServer = createServer((request, response) => {
  if (request.method !== "GET" || request.url !== "/health") {
    response.writeHead(404).end();
    return;
  }
  const state = worker.health();
  response.writeHead(state.ready ? 200 : 503, { "content-type": "application/json", "cache-control": "no-store" });
  response.end(JSON.stringify(state));
});
await new Promise<void>((resolve, reject) => {
  healthServer.once("error", reject);
  healthServer.listen(config.healthPort, "127.0.0.1", resolve);
});
worker.start();
console.info("[email-outbox] worker started", { intervalMs: config.intervalMs, batchSize: config.batchSize, healthPort: config.healthPort });

let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  console.info("[email-outbox] shutdown requested", { signal });
  const drained = await worker.stop(6_000);
  await new Promise<void>((resolve) => healthServer.close(() => resolve()));
  await shutdownDb();
  if (!drained) {
    console.error("[email-outbox] shutdown deadline reached; processing lease will recover after restart");
    process.exitCode = 1;
  } else console.info("[email-outbox] shutdown complete");
}
process.once("SIGTERM", () => { void shutdown("SIGTERM"); });
process.once("SIGINT", () => { void shutdown("SIGINT"); });

process.on("unhandledRejection", (error) => {
  console.error("[email-outbox] unhandled worker rejection", { category: error instanceof Error ? error.name : "UnknownError" });
});
