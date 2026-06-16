import {
  isPriceRevisionRfqStatus,
} from "@contracts/rfq.js";

const SUBMITTED_STATUSES = new Set(["SUBMITTED", "REVISED"]);

/**
 * Whether a vendor may edit/submit a quotation on this RFQ.
 */
export function resolveVendorQuotationAccess(
  rfq,
  ownQuotation,
  pendingPriceRevision,
) {
  const openFlow =
    rfq?.status === "OPEN" &&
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
    isPriceRevisionMode: priceRevisionFlow && !openFlow,
    canSubmitOpen: openFlow,
    revisionBlocked: Boolean(
      pendingPriceRevision &&
        ownQuotation &&
        !priceRevisionFlow &&
        !openFlow,
    ),
  };
}
