/** Enterprise RFQ status transition rules — keep aligned with shared/contracts/rfq.js */

export const RFQ_TERMINAL_STATUSES = ["COMPLETED", "CANCELLED"] as const;

export const RFQ_ACTIVE_STATUSES = [
  "DRAFT",
  "PUBLISHED",
  "CLARIFICATION",
  "OPEN",
  "CLOSED",
  "EVALUATION",
  "NEGOTIATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "AWARDED",
  "CONTRACTING",
  "RE_EVALUATION",
] as const;

/** Statuses where vendors may submit or revise quotations (current round only). */
export const RFQ_BIDDING_OPEN_STATUSES = ["OPEN"] as const;

/** Statuses where evaluation scoring / ranking applies. */
export const RFQ_EVALUATION_STATUSES = [
  "EVALUATION",
  "NEGOTIATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "RE_EVALUATION",
] as const;

/** From which statuses Reopen RFQ (re-evaluation only) is allowed. */
export const RFQ_REOPEN_RFQ_FROM = [
  "AWARDED",
  "EVALUATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "CONTRACTING",
] as const;

/** From which statuses Reopen Bidding (new round) is allowed. */
export const RFQ_REOPEN_BIDDING_FROM = [
  "EVALUATION",
  "CLOSED",
  "AWARDED",
  "AWARD_RECOMMENDATION",
  "FINAL_EVALUATION",
  "PUBLISHED",
] as const;

export function canReopenRfq(status: string): boolean {
  return (RFQ_REOPEN_RFQ_FROM as readonly string[]).includes(status);
}

export function canReopenBidding(status: string): boolean {
  return (RFQ_REOPEN_BIDDING_FROM as readonly string[]).includes(status);
}

export function isEvaluationPhase(status: string): boolean {
  return (RFQ_EVALUATION_STATUSES as readonly string[]).includes(status);
}

export function rankingsVisibleToVendor(rfq: {
  status: string;
  awardedVendorId: string | null;
  rankingsPublishedAt: Date | null;
  leaderboardEnabled?: boolean | null;
}): boolean {
  return Boolean(
    rfq.leaderboardEnabled !== false &&
      (rfq.rankingsPublishedAt ||
        rfq.awardedVendorId ||
        ["AWARDED", "CLOSED", "COMPLETED", "CONTRACTING"].includes(rfq.status)),
  );
}

/** Vendors see the ranking leaderboard only when this was Active on create. Buyers always see it. */
export function isLeaderboardEnabled(rfq: {
  leaderboardEnabled?: boolean | null;
}): boolean {
  return rfq.leaderboardEnabled !== false;
}
