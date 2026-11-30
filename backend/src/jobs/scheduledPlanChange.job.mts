import type { ScheduledTask } from "node-cron";
import cron from "node-cron";
import { PlanChangeExecutionService } from "@/modules/billing/services/plan-change-execution.service.mts";

const CRON_SCHEDULE = process.env.BILLING_SCHEDULED_PLAN_CHANGE_CRON ?? "*/10 * * * *";
const executionService = new PlanChangeExecutionService();
let isRunning = false;
let task: ScheduledTask | null = null;

export async function processScheduledPlanChanges(now = new Date()): Promise<number> {
  if (isRunning) return 0;
  isRunning = true;
  try {
    const result = await executionService.executeScheduledDowngrades(now);
    return result.executed;
  } catch (error) {
    console.error("[cron] Scheduled plan change execution batch failed", error instanceof Error ? error.message : "unknown");
    return 0;
  } finally {
    isRunning = false;
  }
}

export function startScheduledPlanChangeJob(): void {
  if (process.env.DISABLE_BILLING_SCHEDULED_PLAN_CHANGE_CRON === "true" || task) return;
  task = cron.schedule(CRON_SCHEDULE, () => {
    processScheduledPlanChanges().catch((error) => {
      console.error("[cron] Scheduled plan change batch unhandled error", error instanceof Error ? error.message : "unknown");
    });
  });
  console.log(`[cron] Scheduled plan change execution scheduled (${CRON_SCHEDULE})`);
}

export function stopScheduledPlanChangeJob(): void {
  task?.stop();
  task = null;
}

export async function waitForScheduledPlanChangeJobIdle(timeoutMs = 3_000): Promise<void> {
  const start = Date.now();
  while (isRunning && Date.now() - start < timeoutMs) await new Promise((resolve) => setTimeout(resolve, 25));
}
