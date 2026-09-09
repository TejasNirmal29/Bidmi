import type { ScheduledTask } from "node-cron";
import cron from "node-cron";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { runWithOrganization } from "@/lib/orgAls.mts";
import { notifyFire } from "@/modules/shared/lib/side-effects.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";

const CRON_LOCK_ID = 3002;
const BATCH_SIZE = 100;
const CRON_SCHEDULE = process.env.PRICE_REVISION_CRON ?? "*/15 * * * *";

let _isRunning = false;
let _task: ScheduledTask | null = null;

type ExpiredRevisionRow = {
  organizationId: string;
  rfqId: string;
  rfqCode: string;
  vendorId: string;
};

export async function expirePendingPriceRevisions(): Promise<number> {
  if (_isRunning) {
    console.warn("[cron] Price revision expiry job already running — skipping");
    return 0;
  }

  _isRunning = true;
  try {
    const now = new Date();
    const expiredEvents: ExpiredRevisionRow[] = [];

    const count = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CRON_LOCK_ID})`;

      const expired = await tx.priceRevision.findMany({
        where: {
          status: "PENDING",
          AND: [
            // Soft-deleted tenants: do not expire revisions or notify.
            { rfq: { organization: { deletedAt: null } } },
            {
              OR: [
                { respondBy: { lte: now } },
                {
                  respondBy: null,
                  rfq: {
                    status: {
                      in: [
                        "CLOSED",
                        "EVALUATION",
                        "NEGOTIATION",
                        "FINAL_EVALUATION",
                        "AWARD_RECOMMENDATION",
                        "RE_EVALUATION",
                        "AWARDED",
                        "CONTRACTING",
                        "COMPLETED",
                        "CANCELLED",
                      ],
                    },
                  },
                },
              ],
            },
          ],
        },
        select: {
          id: true,
          rfqId: true,
          vendorId: true,
          rfq: { select: { rfqCode: true, organizationId: true } },
        },
        take: BATCH_SIZE,
      });

      if (!expired.length) return 0;

      await tx.priceRevision.updateMany({
        where: { id: { in: expired.map((row) => row.id) } },
        data: { status: "EXPIRED" },
      });

      for (const row of expired) {
        expiredEvents.push({
          organizationId: row.rfq.organizationId,
          rfqId: row.rfqId,
          rfqCode: row.rfq.rfqCode,
          vendorId: row.vendorId,
        });
      }

      console.log(`[cron] Expired ${expired.length} pending price revision(s)`);
      return expired.length;
    });

    // Group by org so vendor-member / notify stay ALS-scoped (defense in depth).
    const byOrg = new Map<string, ExpiredRevisionRow[]>();
    for (const event of expiredEvents) {
      const list = byOrg.get(event.organizationId);
      if (list) list.push(event);
      else byOrg.set(event.organizationId, [event]);
    }

    for (const [organizationId, events] of byOrg) {
      await runWithOrganization(organizationId, async () => {
        const usersByVendor =
          await vendorMemberRepository.findUserIdsGroupedByVendorIds([
            ...new Set(events.map((e) => e.vendorId)),
          ]);
        for (const event of events) {
          notifyFire(usersByVendor.get(event.vendorId) ?? [], {
            title: "Price revision expired",
            bodyText: `The revision request for ${event.rfqCode} has expired.`,
            actionUrl: `/vendor/bids/${event.rfqId}`,
          });
        }
      });
    }

    return count;
  } finally {
    _isRunning = false;
  }
}

export function startPriceRevisionExpiryJob(): void {
  if (process.env.DISABLE_PRICE_REVISION_CRON === "true") {
    console.log(
      "[cron] Price revision expiry job disabled via DISABLE_PRICE_REVISION_CRON",
    );
    return;
  }

  if (_task) return;

  _task = cron.schedule(CRON_SCHEDULE, () => {
    expirePendingPriceRevisions().catch((err) => {
      console.error("[cron] Price revision expiry job failed:", err);
    });
  });

  console.log(`[cron] Price revision expiry job scheduled (${CRON_SCHEDULE})`);
}

export function stopPriceRevisionExpiryJob(): void {
  if (!_task) return;
  _task.stop();
  _task = null;
  console.log("[cron] Price revision expiry job stopped.");
}

/** Await an in-flight tick (or timeout) before closing the DB pool. */
export async function waitForPriceRevisionExpiryJobIdle(
  timeoutMs = 3_000,
): Promise<void> {
  const start = Date.now();
  while (_isRunning) {
    if (Date.now() - start >= timeoutMs) {
      console.warn(
        `[cron] Price revision expiry still running after ${timeoutMs}ms — continuing shutdown`,
      );
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}
