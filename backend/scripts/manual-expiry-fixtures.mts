/**
 * Plant past-due bidding timers / price revisions for soft-delete job QA.
 *
 * Creates (idempotent by rfqCode) in two supplied organizations:
 *   - first organization: RFQ-QA-SOFTDEL-OPEN (will be soft-deleted - jobs must SKIP)
 *   - second organization: RFQ-QA-LIVE-OPEN (stays live - jobs must PROCESS)
 *
 * Usage:
 *   npx dotenv -e .env.development -- npx tsx scripts/manual-expiry-fixtures.mts <soft-delete-org-id> <live-org-id>
 */
import dotenv from "dotenv";
dotenv.config({ path: ".env.development" });

import { prismaUnscoped as prisma } from "../src/lib/prisma.mts";

const [softDeleteOrgId, liveOrgId] = process.argv.slice(2);
if (!softDeleteOrgId || !liveOrgId) {
  throw new Error("Pass the organization IDs for the soft-delete and live fixtures.");
}

const PAST = new Date(Date.now() - 60 * 60 * 1000);

async function ensureOpenExpiredRfq(opts: {
  orgId: string;
  rfqCode: string;
  withPendingRevision: boolean;
}) {
  const org = await prisma.organization.findUnique({
    where: { id: opts.orgId },
  });
  if (!org) throw new Error(`Organization ${opts.orgId} not found`);

  const buyer = await prisma.user.findFirst({
    where: { organizationId: org.id, role: "BUYER", isActive: true },
  });
  if (!buyer) throw new Error(`No active buyer in organization ${opts.orgId}`);

  let rfq = await prisma.rfq.findFirst({
    where: { organizationId: org.id, rfqCode: opts.rfqCode },
  });

  if (!rfq) {
    rfq = await prisma.rfq.create({
      data: {
        organizationId: org.id,
        rfqCode: opts.rfqCode,
        title: `QA expiry fixture (${opts.orgId})`,
        category: "QA",
        requestingDept: "QA",
        status: "OPEN",
        publishedAt: PAST,
        submissionDeadline: PAST,
        createdById: buyer.id,
      },
    });
  } else {
    rfq = await prisma.rfq.update({
      where: { id: rfq.id },
      data: {
        status: "OPEN",
        submissionDeadline: PAST,
        publishedAt: PAST,
      },
    });
  }

  const existingTimer = await prisma.biddingTimer.findUnique({
    where: { rfqId: rfq.id },
  });
  if (existingTimer) {
    await prisma.biddingTimer.update({
      where: { id: existingTimer.id },
      data: {
        status: "ACTIVE",
        expiresAt: PAST,
        closedAt: null,
        startedAt: PAST,
        durationValue: 1,
        durationUnit: "HOURS",
      },
    });
  } else {
    await prisma.biddingTimer.create({
      data: {
        rfqId: rfq.id,
        status: "ACTIVE",
        startedAt: PAST,
        durationValue: 1,
        durationUnit: "HOURS",
        expiresAt: PAST,
      },
    });
  }

  let revisionId: string | null = null;
  if (opts.withPendingRevision) {
    const vendor = await prisma.vendor.findFirst({
      where: { organizationId: org.id, status: "ACTIVE" },
    });
    if (vendor) {
      await prisma.priceRevision.deleteMany({
        where: { rfqId: rfq.id, status: "PENDING" },
      });
      const rev = await prisma.priceRevision.create({
        data: {
          rfqId: rfq.id,
          vendorId: vendor.id,
          requestedById: buyer.id,
          status: "PENDING",
          respondBy: PAST,
          reasonText: "QA soft-delete expiry fixture",
        },
      });
      revisionId = rev.id;
    }
  }

  return {
    orgId: opts.orgId,
    orgId: org.id,
    rfqId: rfq.id,
    rfqCode: rfq.rfqCode,
    revisionId,
  };
}

const softDelTarget = await ensureOpenExpiredRfq({
  orgId: softDeleteOrgId,
  rfqCode: "RFQ-QA-SOFTDEL-OPEN",
  withPendingRevision: true,
});

const liveTarget = await ensureOpenExpiredRfq({
  orgId: liveOrgId,
  rfqCode: "RFQ-QA-LIVE-OPEN",
  withPendingRevision: false,
});

console.log(
  JSON.stringify(
    {
      planted: { softDelTarget, liveTarget },
      next: [
        `1. Soft-delete organization ${softDeleteOrgId} (platform API)`,
        "2. npx tsx scripts/manual-run-expiry-jobs.mts",
        "3. Expect: RFQ-QA-SOFTDEL-OPEN still OPEN; RFQ-QA-LIVE-OPEN CLOSED",
        `4. Restore+activate organization ${softDeleteOrgId} when done with session/counter checks`,
      ],
    },
    null,
    2,
  ),
);

await prisma.$disconnect();
