/**
 * One-off: run bidding-timer + price-revision expiry jobs once (no cron wait).
 *
 * Usage (from backend/):
 *   npx dotenv -e .env.development -- npx tsx scripts/manual-run-expiry-jobs.mts
 *
 * Soft-delete QA: soft-delete an org that has OPEN RFQs / PENDING revisions,
 * run this, then confirm that org's RFQs were NOT closed and no vendor notify
 * fired for it — while a live org with an expired timer still processes.
 */
import dotenv from "dotenv";
dotenv.config({ path: ".env.development" });

import { processExpiredBiddingTimers } from "../src/jobs/biddingTimer.job.mts";
import { expirePendingPriceRevisions } from "../src/jobs/priceRevisionExpiry.job.mts";
import { prismaUnscoped as prisma } from "../src/lib/prisma.mts";

const before = await prisma.biddingTimer.findMany({
  where: { status: "ACTIVE" },
  select: {
    id: true,
    expiresAt: true,
    rfq: {
      select: {
        rfqCode: true,
        status: true,
        organization: { select: { id: true, name: true, deletedAt: true } },
      },
    },
  },
  take: 20,
});

console.log("=== active bidding timers (sample) ===");
console.log(JSON.stringify(before, null, 2));

const closed = await processExpiredBiddingTimers();
const expired = await expirePendingPriceRevisions();

console.log(
  JSON.stringify(
    {
      biddingTimersProcessed: closed,
      priceRevisionsExpired: expired,
      note: "Soft-deleted orgs must be skipped (organization.deletedAt set).",
    },
    null,
    2,
  ),
);

await prisma.$disconnect();
