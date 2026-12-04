import type { ScheduledTask } from "node-cron";
import cron from "node-cron";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { PrismaBillingRepository } from "@/modules/billing/repositories/billing.repository.mts";
import { SubscriptionConcurrencyError, SubscriptionLifecycleService } from "@/modules/billing/services/subscription-lifecycle.service.mts";
import { enqueueEmail } from "@/modules/notification/email-outbox.mts";

const BATCH_SIZE = 100;
const CRON_SCHEDULE = process.env.BILLING_TRIAL_EXPIRY_CRON ?? "*/15 * * * *";
const lifecycle = new SubscriptionLifecycleService(new PrismaBillingRepository());
let isRunning = false;
let task: ScheduledTask | null = null;

/** Queue at most one reminder per trial and threshold; the expiry transition queues TRIAL_EXPIRED separately. */
export async function enqueueTrialExpiryReminders(now = new Date()): Promise<number> {
  let queued = 0;
  for (const daysRemaining of [7, 3, 1] as const) {
    const lowerBound = new Date(now.getTime() + (daysRemaining - 1) * 86_400_000);
    const upperBound = new Date(now.getTime() + daysRemaining * 86_400_000);
    const trials = await prisma.organizationSubscription.findMany({
      where: { status: "TRIALING", trialCatalogEntryId: { not: null }, trialEndsAt: { gt: lowerBound, lte: upperBound }, organization: { deletedAt: null } },
      select: { id: true, organizationId: true, currentPeriodStart: true, trialEndsAt: true, billingCustomer: { select: { contactEmail: true } }, organization: { select: { billingEmail: true } } },
      orderBy: [{ trialEndsAt: "asc" }, { id: "asc" }], take: BATCH_SIZE,
    });
    for (const trial of trials) {
      const recipient = trial.billingCustomer.contactEmail ?? trial.organization.billingEmail;
      if (!recipient) continue;
      const result = await enqueueEmail(prisma, {
        organizationId: trial.organizationId,
        recipient,
        template: "TRIAL_EXPIRY_REMINDER",
        payload: {
          daysRemaining,
          ...(trial.currentPeriodStart ? { trialStartsAt: trial.currentPeriodStart.toISOString() } : {}),
          ...(trial.trialEndsAt ? { trialEndsAt: trial.trialEndsAt.toISOString() } : {}),
        },
        idempotencyKey: `trial-expiry-reminder:${trial.id}:${daysRemaining}`,
      });
      if (result.created) queued += 1;
    }
  }
  return queued;
}

export async function expireEndedBillingTrials(now = new Date()): Promise<number> {
  if (isRunning) return 0;
  isRunning = true;
  try {
    await enqueueTrialExpiryReminders(now);
    const due = await prisma.organizationSubscription.findMany({
      where: { status: "TRIALING", trialEndsAt: { lte: now }, organization: { deletedAt: null } },
      orderBy: [{ trialEndsAt: "asc" }, { id: "asc" }],
      take: BATCH_SIZE,
      select: { id: true, organizationId: true, version: true },
    });
    let expired = 0;
    for (const subscription of due) {
      try {
        const result = await lifecycle.transition({
          organizationId: subscription.organizationId,
          subscriptionId: subscription.id,
          targetStatus: "EXPIRED",
          expectedVersion: subscription.version,
          idempotencyKey: `trial-expiry:${subscription.id}:${subscription.version}`,
          context: { source: "SYSTEM_EXPIRY" },
          reason: "Approved trial term ended",
        });
        if (!result.replayed && result.status === "EXPIRED") expired += 1;
      } catch (error) {
        if (error instanceof SubscriptionConcurrencyError) continue;
        console.error("[cron] Trial expiry failed for subscription", subscription.id, error instanceof Error ? error.name : "unknown");
      }
    }
    return expired;
  } finally {
    isRunning = false;
  }
}

export function startBillingTrialExpiryJob(): void {
  if (process.env.DISABLE_BILLING_TRIAL_EXPIRY_CRON === "true" || task) return;
  task = cron.schedule(CRON_SCHEDULE, () => {
    expireEndedBillingTrials().catch((error) => {
      console.error("[cron] Billing trial expiry batch failed", error instanceof Error ? error.name : "unknown");
    });
  });
  console.log(`[cron] Billing trial expiry scheduled (${CRON_SCHEDULE})`);
}

export function stopBillingTrialExpiryJob(): void {
  task?.stop();
  task = null;
}

export async function waitForBillingTrialExpiryJobIdle(timeoutMs = 3_000): Promise<void> {
  const start = Date.now();
  while (isRunning && Date.now() - start < timeoutMs) await new Promise((resolve) => setTimeout(resolve, 25));
}
