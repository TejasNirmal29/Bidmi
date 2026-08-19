/** Enterprise RFQ status transition rules — keep aligned with shared/contracts/rfq.js */

export const RFQ_TERMINAL_STATUSES = ["COMPLETED", "CANCELLED"] as const;

/** Full RFQ edit (Create Bid) — draft or cancelled (cancelled restores to draft on save). */
export const RFQ_EDITABLE_STATUSES = ["DRAFT", "CANCELLED"] as const;

/** Permanent delete — draft or cancelled only. */
export const RFQ_DELETABLE_STATUSES = ["DRAFT", "CANCELLED"] as const;

/** Cancel anytime except draft (use delete), already cancelled, or completed. */
export const RFQ_NON_CANCELLABLE_STATUSES = [
  "DRAFT",
  "CANCELLED",
  "COMPLETED",
] as const;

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

/** Statuses where vendors may submit or revise quotations. */
export const RFQ_BIDDING_OPEN_STATUSES = ["OPEN"] as const;

/** Statuses where evaluation scoring / ranking applies. */
export const RFQ_EVALUATION_STATUSES = [
  "EVALUATION",
  "NEGOTIATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "RE_EVALUATION",
] as const;

/** After the submission deadline — reopen bidding with a new deadline. */
export const RFQ_REOPEN_BIDDING_FROM = ["CLOSED", "OPEN"] as const;

/** After evaluation or award — re-rank existing quotes (no new bidding). */
export const RFQ_REOPEN_RFQ_FROM = [
  "AWARDED",
  "EVALUATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "CONTRACTING",
] as const;

export function canReopenBidding(status: string): boolean {
  return (RFQ_REOPEN_BIDDING_FROM as readonly string[]).includes(status);
}

export function canReopenRfq(status: string): boolean {
  return (RFQ_REOPEN_RFQ_FROM as readonly string[]).includes(status);
}

export function canEditRfq(status: string): boolean {
  return (RFQ_EDITABLE_STATUSES as readonly string[]).includes(status);
}

export function canDeleteRfq(status: string): boolean {
  return (RFQ_DELETABLE_STATUSES as readonly string[]).includes(status);
}

export function canCancelRfq(status: string): boolean {
  return !(RFQ_NON_CANCELLABLE_STATUSES as readonly string[]).includes(status);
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
        ["AWARDED", "CONTRACTING", "COMPLETED"].includes(rfq.status)),
  );
}

/** Vendors see the ranking leaderboard only when this was Active on create. Buyers always see it. */
export function isLeaderboardEnabled(rfq: {
  leaderboardEnabled?: boolean | null;
}): boolean {
  return rfq.leaderboardEnabled !== false;
}
