/** RFQ lifecycle helpers — keep aligned with backend rfq-workflow.mts */

import { isBiddingDeadlinePassed } from "./countdown";

export const EVALUATION_PHASE_STATUSES = [
  "EVALUATION",
  "NEGOTIATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "RE_EVALUATION",
];

export const NEGOTIATION_TAB_STATUSES = [
  "OPEN",
  "EVALUATION",
  "NEGOTIATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "RE_EVALUATION",
  "CLOSED",
  "AWARDED",
  "CONTRACTING",
  "COMPLETED",
];

export const EVALUATION_TAB_STATUSES = [
  "OPEN",
  ...EVALUATION_PHASE_STATUSES,
  "AWARDED",
  "CLOSED",
  "CONTRACTING",
  "COMPLETED",
];

/** Buyer bid flow shown on RFQ detail. */
export const BID_FLOW_STEPS = [
  {
    key: "DRAFT",
    title: "Create Bid",
    description: "Draft RFQ — vendors cannot see it",
    statuses: ["DRAFT"],
  },
  {
    key: "OPEN",
    title: "Live bid",
    description: "Quotes, offers, ranks & negotiations",
    statuses: ["PUBLISHED", "OPEN"],
  },
  {
    key: "AWARD",
    title: "Award",
    description: "Confirm the winner or reopen",
    statuses: [
      "CLOSED",
      "EVALUATION",
      "NEGOTIATION",
      "FINAL_EVALUATION",
      "AWARD_RECOMMENDATION",
      "RE_EVALUATION",
    ],
  },
  {
    key: "CONTRACTING",
    title: "Purchase orders",
    description: "Draft, approve, then send to vendor",
    statuses: ["AWARDED", "CONTRACTING"],
  },
  {
    key: "COMPLETED",
    title: "Completed",
    description: "Procurement closed",
    statuses: ["COMPLETED"],
  },
];

/** Treat expired OPEN as CLOSED so the UI matches the countdown. */
export function effectiveRfqStatus(rfq) {
  const status = rfq?.status;
  if (!status) return status;
  if (status === "OPEN" && isBiddingDeadlinePassed(rfq)) return "CLOSED";
  return status;
}

export function isLiveBidding(rfq) {
  return String(rfq?.status ?? "") === "OPEN" && !isBiddingDeadlinePassed(rfq);
}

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

export function canStartNegotiation(status, allowNegotiations = true) {
  return status === "OPEN" && allowNegotiations !== false;
}

/** Statuses where POST /rfqs/:id/award is accepted — keep aligned with backend rfq service. */
export const AWARD_ELIGIBLE_STATUSES = [
  "CLOSED",
  "EVALUATION",
  "AWARD_RECOMMENDATION",
  "FINAL_EVALUATION",
  "RE_EVALUATION",
];

export function canAwardRfq(status) {
  return AWARD_ELIGIBLE_STATUSES.includes(status);
}

/** Full edit in Create Bid — draft or cancelled (saved as draft). */
export function canEditRfq(status) {
  return status === "DRAFT" || status === "CANCELLED";
}

/** Permanent delete — draft or cancelled only. */
export function canDeleteRfq(status) {
  return status === "DRAFT" || status === "CANCELLED";
}

/** Cancel anytime except draft (delete instead), already cancelled, or completed. */
export function canCancelRfq(status) {
  return status && !["DRAFT", "CANCELLED", "COMPLETED"].includes(status);
}

/** Reopen bidding after the submission deadline (new deadline required). */
export function canReopenBidding(status) {
  return status === "CLOSED";
}

/** Re-evaluate existing quotes after award (no new bidding). */
export function canReopenRfqForReevaluation(status) {
  return ["AWARDED", "CONTRACTING", "EVALUATION", "FINAL_EVALUATION", "AWARD_RECOMMENDATION"].includes(
    status,
  );
}

export function canCloseAndEvaluate(status) {
  return status === "OPEN" || status === "CLOSED";
}

export function canMarkRfqCompleted(
  status,
  hasIssuedPo,
  { purchaseOrdersEnabled = true } = {},
) {
  if (!purchaseOrdersEnabled) {
    // Business (and other plans without POs): award is the terminal commercial step.
    return status === "AWARDED" || status === "CONTRACTING";
  }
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
  purchaseOrdersEnabled = true,
}) {
  const status = effectiveRfqStatus(rfq);
  if (!status || status === "CANCELLED") return null;

  if (status === "DRAFT") {
    const invited = rfq?.invitedVendors?.length ?? 0;
    return {
      type: "info",
      title: "Ready to publish",
      description:
        invited > 0
          ? `Invite list has ${invited} vendor${invited === 1 ? "" : "s"}. Publish to open bidding and send invitation emails. Invited vendors who have not quoted yet also get a closing-soon reminder before the deadline.`
          : "Review line items and documents, add invites if you want emails, then publish. Public RFQs can still be discovered without invites.",
    };
  }

  if (status === "PUBLISHED") {
    return {
      type: "info",
      title: "Next: Open bidding",
      description:
        "This RFQ was published before bidding started automatically. Open bidding so vendors can submit quotations.",
    };
  }

  if (status === "OPEN" || status === "CLARIFICATION") {
    return {
      type: "info",
      title: "Live bid in progress",
      description:
        "Vendors can quote. Offer a price they can accept or decline. Ranks update live. Negotiate while the countdown runs.",
    };
  }

  if (
    status === "CLOSED" ||
    status === "NEGOTIATION" ||
    EVALUATION_PHASE_STATUSES.includes(status) ||
    canAwardVendor
  ) {
    const l1Hint = l1VendorName ? ` ${l1VendorName} is ranked L1.` : "";
    return {
      type: "info",
      title: "Next: Award or reopen bidding",
      description:
        `Bidding is closed. Rankings are frozen. Award L1, or Reopen RFQ with a new submission deadline so vendors can quote again.${l1Hint}`,
    };
  }

  if (purchaseOrdersEnabled && canCreateAndSendPos) {
    const poStatus = draftPurchaseOrder?.status;
    if (poStatus === "PENDING_APPROVAL") {
      return {
        type: "warning",
        title: "Next: Approve the PO",
        description: `PO ${draftPurchaseOrder.poCode} is waiting for internal approval. You can still edit or reject it. The vendor is not notified until you send it.`,
      };
    }
    if (poStatus === "APPROVED") {
      return {
        type: "success",
        title: "Next: Send to vendor",
        description: `PO ${draftPurchaseOrder.poCode} is ready. You can still edit or reject it, or confirm Send to vendor. Nothing is sent until you confirm.`,
      };
    }
    return {
      type: draftPurchaseOrder ? "warning" : "success",
      title: draftPurchaseOrder ? "Next: Complete the PO" : "Next: Create PO",
      description: draftPurchaseOrder
        ? `PO ${draftPurchaseOrder.poCode} is a draft. Complete missing information and submit for approval. The vendor is not notified until you send it.`
        : `${
            rfq.awardedVendor?.tradingName ?? "The selected vendor"
          } has been awarded. Create a draft purchase order from the winning bid. Do not send until it is approved.`,
    };
  }

  if (
    !purchaseOrdersEnabled &&
    (status === "AWARDED" || status === "CONTRACTING")
  ) {
    return {
      type: "success",
      title: "Next: Mark completed",
      description: `${
        rfq.awardedVendor?.tradingName ?? "The selected vendor"
      } has been awarded. Purchase orders are not on your plan — mark the RFQ completed when procurement is done, or upgrade to enable POs.`,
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
