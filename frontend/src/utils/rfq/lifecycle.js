/** RFQ lifecycle helpers — keep aligned with backend rfq-workflow.mts */

export const EVALUATION_PHASE_STATUSES = [
  "EVALUATION",
  "NEGOTIATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "RE_EVALUATION",
];

export const NEGOTIATION_TAB_STATUSES = [
  "EVALUATION",
  "NEGOTIATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "RE_EVALUATION",
];

export const EVALUATION_TAB_STATUSES = [
  ...EVALUATION_PHASE_STATUSES,
  "AWARDED",
  "CLOSED",
];

export function isEvaluationPhase(status) {
  return EVALUATION_PHASE_STATUSES.includes(status);
}

export function showEvaluationTab(status) {
  return EVALUATION_TAB_STATUSES.includes(status);
}

export function showNegotiationsTab(status) {
  return NEGOTIATION_TAB_STATUSES.includes(status);
}

export function filterQuotationsByRound(quotations = [], round) {
  const target = round ?? 1;
  return quotations.filter((q) => (q.bidRoundNumber ?? 1) === target);
}

export function getCurrentRound(rfq) {
  return rfq?.currentBidRound ?? 1;
}

/** Statuses where POST /rfqs/:id/award is accepted — keep aligned with backend rfq service. */
export const AWARD_ELIGIBLE_STATUSES = [
  "EVALUATION",
  "AWARD_RECOMMENDATION",
  "FINAL_EVALUATION",
  "RE_EVALUATION",
];

export function canAwardRfq(status) {
  return AWARD_ELIGIBLE_STATUSES.includes(status);
}

/** Statuses where POST /rfqs/:id/reopen is accepted — keep aligned with backend rfq-workflow.mts */
export const REOPEN_BIDDING_FROM = [
  "EVALUATION",
  "CLOSED",
  "AWARDED",
  "AWARD_RECOMMENDATION",
  "FINAL_EVALUATION",
  "PUBLISHED",
];

export function canReopenBidding(status) {
  return REOPEN_BIDDING_FROM.includes(status);
}

/** Statuses where DELETE /rfqs/:id is accepted — keep aligned with backend rfq service. */
export const DELETABLE_RFQ_STATUSES = [
  "DRAFT",
  "OPEN",
  "CLOSED",
  "CANCELLED",
];

export function canDeleteRfq(status) {
  return DELETABLE_RFQ_STATUSES.includes(status);
}
