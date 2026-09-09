import type { Prisma } from "@prisma/client";

/** Soft-claims older than this are treated as abandoned (crash mid-SMTP). */
export const CLAIM_STALE_MS = 30 * 60 * 1000;

/**
 * Eligible for claim/send: never permanently sent, and either unclaimed or
 * claim older than CLAIM_STALE_MS (crash recovery). SMTP is external — a
 * process kill after SMTP success but before markClosingReminderSent can still
 * cause one duplicate after reclaim; that window is intentional vs never-send.
 */
export function pendingReminderWhere(now: Date): Prisma.RfqVendorWhereInput {
  const staleBefore = new Date(now.getTime() - CLAIM_STALE_MS);
  return {
    closingReminderSentAt: null,
    OR: [
      { closingReminderClaimedAt: null },
      { closingReminderClaimedAt: { lt: staleBefore } },
    ],
  };
}
