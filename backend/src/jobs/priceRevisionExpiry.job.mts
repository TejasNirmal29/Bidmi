import cron from "node-cron";
import { prisma } from "@/lib/prisma.mts";
import { notifyFire } from "@/modules/shared/lib/side-effects.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";

const CRON_LOCK_ID = 3002;
const BATCH_SIZE = 100;
const CRON_SCHEDULE = process.env.PRICE_REVISION_CRON ?? "*/15 * * * *";

let _isRunning = false;

type ExpiredRevisionRow = {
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
          respondBy: { lte: now },
        },
        select: {
          id: true,
          rfqId: true,
          vendorId: true,
          rfq: { select: { rfqCode: true } },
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
          rfqId: row.rfqId,
          rfqCode: row.rfq.rfqCode,
          vendorId: row.vendorId,
        });
      }

      console.log(`[cron] Expired ${expired.length} pending price revision(s)`);
      return expired.length;
    });

    for (const event of expiredEvents) {
      const vendorUserIds =
        await vendorMemberRepository.findUserIdsByVendorIds([event.vendorId]);
      notifyFire(vendorUserIds, {
        title: "Price revision expired",
        bodyText: `The revision request for ${event.rfqCode} has expired.`,
        actionUrl: `/vendor/bids/${event.rfqId}`,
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

  cron.schedule(CRON_SCHEDULE, () => {
    expirePendingPriceRevisions().catch((err) => {
      console.error("[cron] Price revision expiry job failed:", err);
    });
  });

  console.log(`[cron] Price revision expiry job scheduled (${CRON_SCHEDULE})`);
}
