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
  "CONTRACTING",
  "COMPLETED",
];

/** Buyer bid flow shown on RFQ detail (7 steps after merging close/evaluate and award). */
export const BID_FLOW_STEPS = [
  {
    key: "DRAFT",
    title: "Draft",
    description: "Create & configure RFQ",
    statuses: ["DRAFT"],
  },
  {
    key: "PUBLISHED",
    title: "Published",
    description: "Notify invited vendors",
    statuses: ["PUBLISHED"],
  },
  {
    key: "OPEN",
    title: "Open",
    description: "Quotes & clarifications",
    statuses: ["OPEN", "CLARIFICATION"],
  },
  {
    key: "EVALUATION",
    title: "Close & Evaluate",
    description: "Close bidding, rank, negotiate",
    statuses: [
      "CLOSED",
      "EVALUATION",
      "NEGOTIATION",
      "FINAL_EVALUATION",
      "RE_EVALUATION",
    ],
  },
  {
    key: "AWARDED",
    title: "Award",
    description: "Approve rankings & select winner",
    statuses: ["AWARD_RECOMMENDATION", "AWARDED"],
  },
  {
    key: "CONTRACTING",
    title: "Create & Send POs",
    description: "Generate and issue purchase orders",
    statuses: ["CONTRACTING"],
  },
  {
    key: "COMPLETED",
    title: "Completed",
    description: "Procurement closed",
    statuses: ["COMPLETED"],
  },
];

export function bidFlowStepIndex(status) {
  if (!status || status === "CANCELLED") return -1;
  const index = BID_FLOW_STEPS.findIndex((step) =>
    step.statuses.includes(status),
  );
  return index >= 0 ? index : 0;
}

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

export function canCloseAndEvaluate(status) {
  return status === "OPEN" || status === "CLOSED";
}

export function canMarkRfqCompleted(status, hasIssuedPo) {
  return status === "CONTRACTING" && Boolean(hasIssuedPo);
}

/**
 * Next-step copy for Bid Detail. Keep in lockstep with BID_FLOW_STEPS.
 */
export function getBidFlowGuidance({
  rfq,
  canAwardVendor,
  canCreateAndSendPos,
  draftPurchaseOrder,
  hasIssuedPo,
  l1VendorName,
}) {
  const status = rfq?.status;
  if (!status || status === "CANCELLED") return null;

  if (status === "DRAFT") {
    return {
      type: "info",
      title: "Next: Publish",
      description:
        "Review line items, documents, and invited vendors, then publish to notify suppliers.",
    };
  }

  if (status === "PUBLISHED") {
    return {
      type: "info",
      title: "Next: Open bidding",
      description:
        "Vendors have been notified. Open bidding so they can submit quotations.",
    };
  }

  if (status === "OPEN" || status === "CLARIFICATION") {
    return {
      type: "info",
      title: "Next: Close & Evaluate",
      description:
        "When submissions are in, close bidding to unseal quotes and start ranking.",
    };
  }

  if (status === "CLOSED") {
    return {
      type: "info",
      title: "Next: Close & Evaluate",
      description:
        "Quotes are unsealed. Move to evaluation to rank vendors and negotiate.",
    };
  }

  if (status === "NEGOTIATION") {
    return {
      type: "info",
      title: "Next: Award",
      description:
        "Finish negotiation threads, then award a vendor from Evaluation Results.",
    };
  }

  if (canAwardVendor) {
    const l1Hint = l1VendorName ? ` ${l1VendorName} is ranked L1.` : "";
    return {
      type: "info",
      title: "Next: Award",
      description:
        status === "AWARD_RECOMMENDATION"
          ? `Rankings are approved.${l1Hint} Award the winner, then create and send the PO.`
          : `Rank, negotiate if needed, then award a vendor.${l1Hint}`,
    };
  }

  if (canCreateAndSendPos) {
    return {
      type: draftPurchaseOrder ? "warning" : "success",
      title: "Next: Create & Send POs",
      description: draftPurchaseOrder
        ? `Draft PO ${draftPurchaseOrder.poCode} is ready. Send it to notify the vendor.`
        : `${
            rfq.awardedVendor?.tradingName ?? "The selected vendor"
          } has been awarded. Create and send the purchase order.`,
    };
  }

  if (status === "CONTRACTING" && hasIssuedPo) {
    return {
      type: "info",
      title: "Next: Mark completed",
      description:
        "The purchase order has been sent. Track acknowledgement on Purchase Orders, then mark the RFQ completed.",
    };
  }

  if (status === "COMPLETED") {
    return {
      type: "success",
      title: "Procurement completed",
      description:
        "This RFQ is closed. Export or review history from the tabs below.",
    };
  }

  return null;
}
