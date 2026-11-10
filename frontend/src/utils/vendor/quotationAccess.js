import {
  isPriceRevisionRfqStatus,
} from "@contracts/rfq.js";
import { getBiddingEndsAt } from "@utils/rfq/countdown";

const SUBMITTED_STATUSES = new Set(["SUBMITTED", "REVISED"]);

function biddingDeadlinePassed(rfq) {
  const endsAt = getBiddingEndsAt(rfq);
  return endsAt != null && endsAt <= Date.now();
}

/**
 * Whether a vendor may edit/submit a quotation on this RFQ.
 * `ownQuotation` must be the current-round quote only.
 */
export function resolveVendorQuotationAccess(
  rfq,
  ownQuotation,
  pendingPriceRevision,
) {
  const openFlow =
    rfq?.status === "OPEN" &&
    !biddingDeadlinePassed(rfq) &&
    (!ownQuotation ||
      ownQuotation.status === "DRAFT" ||
      (rfq.allowQuotationRevisions &&
        SUBMITTED_STATUSES.has(ownQuotation.status)));

  const priceRevisionFlow = Boolean(
    pendingPriceRevision &&
      ownQuotation &&
      (SUBMITTED_STATUSES.has(ownQuotation.status) ||
        ownQuotation.status === "DRAFT") &&
      isPriceRevisionRfqStatus(rfq?.status),
  );

  return {
    canSubmit: openFlow || priceRevisionFlow,
    // Backend gives a pending buyer price revision precedence over ordinary
    // open-round revisions and requires the response to be finalized at once.
    isPriceRevisionMode: priceRevisionFlow,
    canSubmitOpen: openFlow,
    revisionBlocked: Boolean(
      pendingPriceRevision &&
        ownQuotation &&
        !priceRevisionFlow &&
        !openFlow,
    ),
  };
}
