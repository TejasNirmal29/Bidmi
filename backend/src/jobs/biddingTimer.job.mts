import type { ScheduledTask } from "node-cron";
import cron from "node-cron";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { runWithOrganization } from "@/lib/orgAls.mts";
import { notifyFire } from "@/modules/shared/lib/side-effects.mts";
import { rfqRealtimeFire } from "@/modules/shared/lib/realtime-events.mts";
import { SOCKET_EVENTS } from "@/modules/realtime/types/events.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { negotiationRepository } from "@/modules/negotiation/repository.mts";
import { bidRankingService } from "@/modules/bid-ranking/service.mts";

const CRON_LOCK_ID = 3001;
const BATCH_SIZE = 50;
const CRON_SCHEDULE = process.env.BIDDING_TIMER_CRON ?? "* * * * *";

let _isRunning = false;
let _task: ScheduledTask | null = null;

type ExpiredTimerRow = {
  rfqId: string;
  rfqCode: string;
  organizationId: string;
  vendorIds: string[];
};

/**
 * Processes expired bidding timers idempotently.
 * Uses a global advisory lock so only one instance runs at a time.
 */
export async function processExpiredBiddingTimers(): Promise<number> {
  if (_isRunning) {
    console.warn("[cron] Bidding timer job already running — skipping overlap");
    return 0;
  }

  _isRunning = true;
  try {
    const closedEvents: ExpiredTimerRow[] = [];

    const count = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CRON_LOCK_ID})`;

      const now = new Date();
      const expiredTimers = await tx.biddingTimer.findMany({
        where: {
          status: "ACTIVE",
          AND: [
            {
              rfq: {
                status: "OPEN",
                // Soft-deleted tenants: do not close RFQs or notify.
                organization: { deletedAt: null },
              },
            },
            {
              OR: [
                { expiresAt: { lte: now } },
                { rfq: { submissionDeadline: { lte: now } } },
              ],
            },
          ],
        },
        select: {
          id: true,
          rfqId: true,
          status: true,
          startedAt: true,
          durationValue: true,
          durationUnit: true,
          expiresAt: true,
          rfq: {
            select: {
              status: true,
              rfqCode: true,
              organizationId: true,
              submissionDeadline: true,
              invitedVendors: { select: { vendorId: true } },
            },
          },
        },
        take: BATCH_SIZE,
        orderBy: [{ expiresAt: "asc" }, { startedAt: "asc" }],
      });

      if (!expiredTimers.length) return 0;

      for (const timer of expiredTimers) {
        if (timer.rfq.status === "OPEN") {
          await tx.rfq.update({
            where: { id: timer.rfqId },
            data: { status: "CLOSED", commercialUnsealedAt: now },
          });
          await tx.priceRevision.updateMany({
            where: { rfqId: timer.rfqId, status: "PENDING" },
            data: { status: "EXPIRED" },
          });
          await tx.rfqActivityEvent.create({
            data: {
              rfqId: timer.rfqId,
              eventLabel: "Bidding closed (deadline reached)",
              eventDetail: `Submission window closed for ${timer.rfq.rfqCode}. Award L1 or reopen for re-evaluation.`,
              occurredAt: now,
            },
          });
          closedEvents.push({
            rfqId: timer.rfqId,
            rfqCode: timer.rfq.rfqCode,
            organizationId: timer.rfq.organizationId,
            vendorIds: timer.rfq.invitedVendors.map((iv) => iv.vendorId),
          });
        }

        await tx.biddingTimer.update({
          where: { id: timer.id },
          data: { status: "CLOSED", closedAt: now },
        });
      }

      console.log(
        `[cron] Processed ${expiredTimers.length} expired bidding timer(s)`,
      );
      return expiredTimers.length;
    });

    for (const event of closedEvents) {
      await runWithOrganization(event.organizationId, async () => {
        await negotiationRepository.closeOpenByRfq(event.rfqId);
        await bidRankingService.recalculateSilently(event.rfqId);

        if (event.vendorIds.length) {
          const vendorUserIds =
            await vendorMemberRepository.findUserIdsByVendorIds(event.vendorIds);
          notifyFire(vendorUserIds, {
            title: "Bidding closed",
            bodyText: `The submission window for ${event.rfqCode} has ended. The buyer can award or reopen the RFQ for re-evaluation.`,
            actionUrl: `/vendor/bids/${event.rfqId}`,
          });
        }

        rfqRealtimeFire(SOCKET_EVENTS.RFQ_CLOSED, {
          rfqId: event.rfqId,
          rfqCode: event.rfqCode,
          status: "CLOSED",
          updatedAt: new Date().toISOString(),
        });
      });
    }

    return count;
  } finally {
    _isRunning = false;
  }
}

export function startBiddingTimerJob(): void {
  if (process.env.DISABLE_BIDDING_TIMER_CRON === "true") {
    console.log(
      "[cron] Bidding timer job disabled via DISABLE_BIDDING_TIMER_CRON",
    );
    return;
  }

  if (_task) return;

  _task = cron.schedule(CRON_SCHEDULE, () => {
    processExpiredBiddingTimers().catch((err) => {
      console.error("[cron] Bidding timer job failed:", err);
    });
  });

  console.log(`[cron] Bidding timer job scheduled (${CRON_SCHEDULE})`);
}

export function stopBiddingTimerJob(): void {
  if (!_task) return;
  _task.stop();
  _task = null;
  console.log("[cron] Bidding timer job stopped.");
}

/** Await an in-flight tick (or timeout) before closing the DB pool. */
export async function waitForBiddingTimerJobIdle(
  timeoutMs = 3_000,
): Promise<void> {
  const start = Date.now();
  while (_isRunning) {
    if (Date.now() - start >= timeoutMs) {
      console.warn(
        `[cron] Bidding timer still running after ${timeoutMs}ms — continuing shutdown`,
      );
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}
