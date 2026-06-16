import cron from "node-cron";
import { prisma } from "@/lib/prisma.mts";
import { notifyFire } from "@/modules/shared/lib/side-effects.mts";
import { rfqRealtimeFire } from "@/modules/shared/lib/realtime-events.mts";
import { SOCKET_EVENTS } from "@/modules/realtime/types/events.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";

const CRON_LOCK_ID = 3001;
const BATCH_SIZE = 50;
const CRON_SCHEDULE = process.env.BIDDING_TIMER_CRON ?? "*/5 * * * *";

let _isRunning = false;

type ExpiredTimerRow = {
  rfqId: string;
  rfqCode: string;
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
      const activeTimers = await tx.biddingTimer.findMany({
        where: { status: "ACTIVE" },
        select: {
          id: true,
          rfqId: true,
          startedAt: true,
          durationValue: true,
          durationUnit: true,
          rfq: {
            select: {
              status: true,
              rfqCode: true,
              invitedVendors: { select: { vendorId: true } },
            },
          },
        },
        take: BATCH_SIZE,
        orderBy: { startedAt: "asc" },
      });

      const expiredTimers = activeTimers.filter((timer) => {
        const durationMs =
          timer.durationUnit === "HOURS"
            ? timer.durationValue * 60 * 60 * 1000
            : timer.durationValue * 24 * 60 * 60 * 1000;
        const expiresAt = new Date(timer.startedAt.getTime() + durationMs);
        return expiresAt <= now;
      });

      if (!expiredTimers.length) return 0;

      for (const timer of expiredTimers) {
        if (timer.rfq.status === "OPEN") {
          await tx.rfq.update({
            where: { id: timer.rfqId },
            data: { status: "CLOSED", commercialUnsealedAt: now },
          });
          const currentRound = await tx.rfq.findUnique({
            where: { id: timer.rfqId },
            select: { currentBidRound: true },
          });
          if (currentRound) {
            await tx.bidRound.updateMany({
              where: {
                rfqId: timer.rfqId,
                roundNumber: currentRound.currentBidRound,
              },
              data: { status: "SUBMISSION_CLOSED", closedAt: now },
            });
          }
          await tx.rfqActivityEvent.create({
            data: {
              rfqId: timer.rfqId,
              eventLabel: "Bidding closed (deadline reached)",
              eventDetail: `Submission window closed for ${timer.rfq.rfqCode}. Sealed quotes are now visible to the buyer.`,
              occurredAt: now,
            },
          });
          closedEvents.push({
            rfqId: timer.rfqId,
            rfqCode: timer.rfq.rfqCode,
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
      if (!event.vendorIds.length) continue;
      const vendorUserIds =
        await vendorMemberRepository.findUserIdsByVendorIds(event.vendorIds);
      notifyFire(vendorUserIds, {
        title: "Bidding closed",
        bodyText: `The submission window for ${event.rfqCode} has ended.`,
        actionUrl: `/vendor/bids/${event.rfqId}`,
      });

      const rfq = await rfqRepository.findById(event.rfqId);
      if (rfq) {
        rfqRealtimeFire(SOCKET_EVENTS.RFQ_CLOSED, {
          rfqId: event.rfqId,
          rfqCode: rfq.rfqCode,
          title: rfq.title,
          status: rfq.status,
          updatedAt: new Date().toISOString(),
        });
      }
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

  cron.schedule(CRON_SCHEDULE, () => {
    processExpiredBiddingTimers().catch((err) => {
      console.error("[cron] Bidding timer job failed:", err);
    });
  });

  console.log(`[cron] Bidding timer job scheduled (${CRON_SCHEDULE})`);
}
