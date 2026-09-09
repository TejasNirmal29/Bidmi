import dotenv from "dotenv";
dotenv.config({ path: ".env.development" });

import { prismaUnscoped as prisma } from "../src/lib/prisma.mts";

const now = new Date();

const activeTimers = await prisma.biddingTimer.findMany({
  where: { status: "ACTIVE" },
  select: {
    id: true,
    expiresAt: true,
    rfq: {
      select: {
        rfqCode: true,
        status: true,
        submissionDeadline: true,
        organization: { select: { slug: true, deletedAt: true, status: true } },
      },
    },
  },
});

const pendingRevisions = await prisma.priceRevision.findMany({
  where: { status: "PENDING" },
  select: {
    id: true,
    respondBy: true,
    rfq: {
      select: {
        rfqCode: true,
        status: true,
        organization: { select: { slug: true, deletedAt: true, status: true } },
      },
    },
  },
  take: 50,
});

const expirableTimers = activeTimers.filter((t) => {
  const exp = t.expiresAt && t.expiresAt <= now;
  const deadline =
    t.rfq.submissionDeadline && t.rfq.submissionDeadline <= now;
  return t.rfq.status === "OPEN" && (exp || deadline);
});

const expirableRevisions = pendingRevisions.filter((r) => {
  if (r.respondBy && r.respondBy <= now) return true;
  if (
    r.respondBy == null &&
    [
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
    ].includes(r.rfq.status)
  ) {
    return true;
  }
  return false;
});

console.log(
  JSON.stringify(
    {
      now: now.toISOString(),
      activeTimerCount: activeTimers.length,
      expirableOpenTimers: expirableTimers.map((t) => ({
        rfqCode: t.rfq.rfqCode,
        slug: t.rfq.organization.slug,
        deletedAt: t.rfq.organization.deletedAt,
        expiresAt: t.expiresAt,
        submissionDeadline: t.rfq.submissionDeadline,
      })),
      pendingRevisionCount: pendingRevisions.length,
      expirablePendingRevisions: expirableRevisions.map((r) => ({
        id: r.id,
        rfqCode: r.rfq.rfqCode,
        slug: r.rfq.organization.slug,
        deletedAt: r.rfq.organization.deletedAt,
        respondBy: r.respondBy,
        rfqStatus: r.rfq.status,
      })),
      jobQaReady:
        expirableTimers.length > 0 || expirableRevisions.length > 0
          ? "HAVE work — soft-delete one org's rows then run manual-run-expiry-jobs"
          : "NO past-due work — seed/force expire before treating job run as green",
    },
    null,
    2,
  ),
);

await prisma.$disconnect();
