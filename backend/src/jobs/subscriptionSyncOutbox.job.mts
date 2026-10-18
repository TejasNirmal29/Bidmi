import type { ScheduledTask } from "node-cron";
import cron from "node-cron";
import { processSubscriptionSyncOutbox } from "@/modules/iravya-procurement/service.mts";

const CRON_SCHEDULE = process.env.IRAVYA_SYNC_OUTBOX_CRON ?? "* * * * *";
const BATCH_LIMIT = 20;

let task: ScheduledTask | null = null;
let isRunning = false;

export async function processDueSubscriptionSyncOutbox() {
  if (isRunning) return;
  isRunning = true;
  try {
    const summary = await processSubscriptionSyncOutbox(BATCH_LIMIT);
    if (summary.attempted || summary.failed) {
      console.info("[iravya-procurement] Subscription sync outbox processed", summary);
    }
  } catch (error) {
    console.error("[iravya-procurement] Subscription sync outbox job failed", error);
  } finally {
    isRunning = false;
  }
}

export function startSubscriptionSyncOutboxJob() {
  if (process.env.DISABLE_IRAVYA_SYNC_OUTBOX_CRON === "true" || task) return;
  void processDueSubscriptionSyncOutbox();
  task = cron.schedule(CRON_SCHEDULE, () => void processDueSubscriptionSyncOutbox());
  console.info(`[cron] Iravya subscription sync outbox scheduled (${CRON_SCHEDULE})`);
}

export function stopSubscriptionSyncOutboxJob() {
  task?.stop();
  task = null;
}

export async function waitForSubscriptionSyncOutboxIdle(timeoutMs = 3_000) {
  const start = Date.now();
  while (isRunning && Date.now() - start < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
