/**

 * RFQ visibility and private bidding rules — enforced at read time in services.

 */

import { resolveIsTechnicalForDocumentType } from "@/modules/quotation/quotation-document-compliance.mts";
import { isVendorVisiblePoDocument } from "@/modules/purchase-order/documents.mts";
import type { Decimalish } from "./decimalish.mts";
import { computeComparableCommercialAmount } from "./quotation-math.mts";

export type RfqVisibilityShape = {

  organizationId?: string | null;

  rfqType?: string | null;

  vendorSelectionMode?: string | null;

  isBlindBidding?: boolean;

  requireTechnicalBid?: boolean;

  commercialUnsealedAt?: Date | string | null;

  status?: string;

  documentRequirements?: Array<{
    audience?: string;
    documentType?: string;
    isTechnical?: boolean;
  }>;

  invitedVendors?: Array<{ vendorId: string; vendor?: unknown }>;

  purchaseOrders?: Array<{
    vendorId?: string;
    status?: string;
    documents?: Array<{
      documentType?: string | null;
      sendToVendor?: boolean | null;
    }>;
  }>;

  awardedVendor?: unknown;

  quotations?: Array<{

    vendorId: string;

    status?: string;

    grandTotal?: unknown;

    documents?: Array<{ isTechnical?: boolean; documentType?: string }>;

  }>;

  negotiations?: Array<{ vendorId: string }>;

  priceRevisions?: Array<{
    vendorId: string;
    status?: string;
    reasonText?: string | null;
    offeredAmount?: unknown;
    respondBy?: Date | string | null;
  }>;

  bidRankings?: Array<{
    quotedAmount?: unknown;
    rankPosition?: unknown;
    rankLabel?: unknown;
  }>;

  auditLogs?: unknown[];

  awardedVendorId?: string | null;

  awardedAmount?: unknown;

  budgetAmount?: unknown;

  awardNotes?: string | null;

  quotesSealed?: boolean;

  commercialSealed?: boolean;

  responseSummary?: {

    invitedVendorCount: number;

    quotationsSubmittedCount: number;

  };

  vendorOutcome?: string;

};



export const RfqType = {

  PUBLIC: "PUBLIC",

  PRIVATE: "PRIVATE",

} as const;



export const VendorSelectionMode = {

  OPEN: "OPEN",

  SPECIFIC: "SPECIFIC",

  CATEGORY: "CATEGORY",

  SEALED: "SEALED",

} as const;



const UNSEALED_STATUSES = new Set([
  "CLOSED",
  "EVALUATION",
  "NEGOTIATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "RE_EVALUATION",
  "AWARDED",
  "CONTRACTING",
  "COMPLETED",
]);

const SUBMITTED_STATUSES = new Set(["SUBMITTED", "REVISED"]);

const VENDOR_VISIBLE_PO_STATUSES = new Set([
  "ISSUED",
  "ACKNOWLEDGED",
  "DELIVERED",
]);

export function pickSubmittedQuotationForVendor<
  T extends {
    vendorId: string;
    status?: string;
  },
>(
  quotations: T[] | null | undefined,
  vendorId: string,
): T | undefined {
  return (quotations ?? []).find(
    (q) =>
      q.vendorId === vendorId && SUBMITTED_STATUSES.has(String(q.status ?? "")),
  );
}

/** Reverse-auction award: lowest submitted quote for the vendor. */
export function pickBestSubmittedQuotationForVendor<
  T extends {
    vendorId: string;
    status?: string;
    grandTotal?: Decimalish;
    subtotalAmount?: Decimalish;
    lines?: Array<{ freightAmount?: Decimalish }>;
  },
>(
  quotations: T[] | null | undefined,
  vendorId: string,
  commercialComparisonMode = "GRAND_TOTAL",
): T | undefined {
  const submitted = pickSubmittedQuotationForVendor(quotations, vendorId);
  if (!submitted) return undefined;

  const submittedAll = (quotations ?? []).filter(
    (q) =>
      q.vendorId === vendorId && SUBMITTED_STATUSES.has(String(q.status ?? "")),
  );
  if (submittedAll.length <= 1) return submitted;

  let best = submittedAll[0];
  let bestAmount = computeComparableCommercialAmount(best, commercialComparisonMode);

  for (const quote of submittedAll.slice(1)) {
    const amount = computeComparableCommercialAmount(quote, commercialComparisonMode);
    if (amount < bestAmount) {
      best = quote;
      bestAmount = amount;
    }
  }

  return best;
}



export function isPublicOpenRfq(rfq: RfqVisibilityShape): boolean {

  return (

    String(rfq.rfqType ?? RfqType.PRIVATE).toUpperCase() === RfqType.PUBLIC &&

    String(rfq.vendorSelectionMode ?? "").toUpperCase() === VendorSelectionMode.OPEN

  );

}



export function isPrivateRfq(rfq: RfqVisibilityShape): boolean {

  return String(rfq.rfqType ?? RfqType.PRIVATE).toUpperCase() === RfqType.PRIVATE;

}



export function isSealedMode(rfq: RfqVisibilityShape): boolean {

  return (

    String(rfq.vendorSelectionMode ?? "").toUpperCase() ===

      VendorSelectionMode.SEALED || Boolean(rfq.isBlindBidding)

  );

}



export function isSpecificMode(rfq: RfqVisibilityShape): boolean {

  return (

    String(rfq.vendorSelectionMode ?? "").toUpperCase() ===

    VendorSelectionMode.SPECIFIC

  );

}



export function vendorIsInvited(

  rfq: RfqVisibilityShape,

  vendorId: string,

): boolean {

  return (

    rfq.invitedVendors?.some((iv) => iv.vendorId === vendorId) ?? false

  );

}



export function vendorCanAccessRfq(

  rfq: RfqVisibilityShape,

  vendorId: string,

  vendorOrganizationId?: string | null,

): boolean {

  // Public (and invited) RFQs are only visible within the same buyer org.
  if (!rfq.organizationId || !vendorOrganizationId) {
    return false;
  }
  if (rfq.organizationId !== vendorOrganizationId) {
    return false;
  }

  if (isPublicOpenRfq(rfq)) {
    return true;
  }

  return vendorIsInvited(rfq, vendorId);

}



export function quotesUnsealedForBuyer(rfq: RfqVisibilityShape): boolean {

  if (!isSealedMode(rfq)) return true;

  if (rfq.commercialUnsealedAt) return true;

  return UNSEALED_STATUSES.has(String(rfq.status ?? ""));

}

/** Strip commercial ranking fields so sealed RFQs cannot leak L1 prices. */
export function sealRankingRowsForBuyer<
  T extends {
    quotedAmount?: unknown;
    rankPosition?: unknown;
    rankLabel?: unknown;
  },
>(rows: T[] | null | undefined, rfq: RfqVisibilityShape): T[] {
  if (!rows?.length) return [];
  if (quotesUnsealedForBuyer(rfq)) return rows;
  return rows.map((row) => ({
    ...row,
    quotedAmount: null,
    rankPosition: null,
    rankLabel: null,
  }));
}



export function commercialEnvelopeUnsealedForBuyer(

  rfq: RfqVisibilityShape,

): boolean {

  if (!rfq.requireTechnicalBid) return true;

  if (UNSEALED_STATUSES.has(String(rfq.status ?? ""))) return true;

  return Boolean(rfq.commercialUnsealedAt);

}



function isTechnicalDocForBuyer(
  documentType: string | undefined,
  rfq: RfqVisibilityShape,
): boolean {
  return resolveIsTechnicalForDocumentType(
    documentType ?? "",
    rfq.documentRequirements ?? [],
  );
}

/**
 * Hide commercial quotation files while quotes or the commercial envelope are sealed.
 * Technical classification comes from RFQ requirements only (not client/stored flags).
 */
function filterQuotationDocumentsForBuyer<T extends { isTechnical?: boolean; documentType?: string }>(
  documents: T[] | undefined,
  rfq: RfqVisibilityShape,
): T[] {
  if (!documents?.length) return [];

  const quotesOpen = quotesUnsealedForBuyer(rfq);
  const commercialOpen = commercialEnvelopeUnsealedForBuyer(rfq);
  if (quotesOpen && commercialOpen) return documents;

  return documents.filter((doc) =>
    isTechnicalDocForBuyer(doc.documentType, rfq),
  );
}



const PRIVATE_MODES_REQUIRING_VENDORS = [

  VendorSelectionMode.SPECIFIC,

  VendorSelectionMode.CATEGORY,

  VendorSelectionMode.SEALED,

] as const;



export function validateCreateRfqModes(input: {

  rfqType: string;

  vendorSelectionMode: string;

  invitedVendorIds: string[];

}): void {

  const rfqType = String(input.rfqType).toUpperCase();

  const mode = String(input.vendorSelectionMode).toUpperCase();



  if (rfqType === RfqType.PUBLIC) {

    if (mode !== VendorSelectionMode.OPEN) {

      throw new Error("Public RFQs must use OPEN vendor selection mode");

    }

    return;

  }



  if (rfqType === RfqType.PRIVATE) {

    if (mode === VendorSelectionMode.OPEN) {

      throw new Error("Private RFQs cannot use OPEN vendor selection mode");

    }

    if (

      (PRIVATE_MODES_REQUIRING_VENDORS as readonly string[]).includes(mode) &&

      input.invitedVendorIds.length < 1

    ) {

      throw new Error("Private RFQs require at least one invited vendor");

    }

  }

}



export function resolveBlindBidding(input: {

  vendorSelectionMode: string;

  isBlindBidding?: boolean;

}): boolean {

  if (

    String(input.vendorSelectionMode).toUpperCase() === VendorSelectionMode.SEALED

  ) {

    return true;

  }

  return Boolean(input.isBlindBidding);

}



export function sanitizeQuotationForBuyer<
  T extends {
    status?: string | null;
    subtotalAmount?: unknown;
    totalGstAmount?: unknown;
    grandTotal?: unknown;
    lines?: Array<{
      unitPrice?: unknown;
      lineTotal?: unknown;
      [key: string]: unknown;
    }>;
    documents?: Array<{ isTechnical?: boolean; documentType?: string }>;
  },
>(quotation: T, rfq: RfqVisibilityShape): T {
  const pricingSealed = !quotesUnsealedForBuyer(rfq);
  const commercialSealed =
    Boolean(rfq.requireTechnicalBid) && !commercialEnvelopeUnsealedForBuyer(rfq);

  if (!pricingSealed && !commercialSealed) return quotation;

  return {
    ...quotation,
    ...(pricingSealed
      ? {
          subtotalAmount: null,
          totalGstAmount: null,
          grandTotal: null,
          status: quotation.status === "DRAFT" ? "DRAFT" : "SUBMITTED",
          lines: (quotation.lines ?? []).map((line) => ({
            ...line,
            unitPrice: null,
            lineTotal: null,
          })),
        }
      : {}),
    documents:
      pricingSealed || commercialSealed
        ? filterQuotationDocumentsForBuyer(quotation.documents, rfq)
        : quotation.documents,
  } as T;
}



export function sanitizeRfqForBuyer<T extends RfqVisibilityShape>(rfq: T): T {

  const pricingSealed = !quotesUnsealedForBuyer(rfq);

  const commercialSealed =

    Boolean(rfq.requireTechnicalBid) && !commercialEnvelopeUnsealedForBuyer(rfq);



  if (!pricingSealed && !commercialSealed) return rfq;



  return {

    ...rfq,

    quotations: (rfq.quotations ?? []).map((q) => ({

      ...q,

      ...(pricingSealed

        ? {

            grandTotal: null,

            status: q.status === "DRAFT" ? "DRAFT" : "SUBMITTED",

          }

        : {}),

      documents:
      pricingSealed || commercialSealed
        ? filterQuotationDocumentsForBuyer(q.documents, rfq)
        : q.documents,

    })),

    quotesSealed: pricingSealed,

    commercialSealed,

    bidRankings: sealRankingRowsForBuyer(rfq.bidRankings, rfq),

  } as T;

}



export function sanitizeRfqForVendor<T extends RfqVisibilityShape>(

  rfq: T,

  vendorId: string,

): T {

  const ownQuotations = (rfq.quotations ?? []).filter(

    (q) => q.vendorId === vendorId,

  );

  const ownNegotiations = (rfq.negotiations ?? []).filter(

    (n) => n.vendorId === vendorId,

  );



  const invitedCount = rfq.invitedVendors?.length ?? 0;

  const submittedCount = (rfq.quotations ?? []).filter((q) =>
    SUBMITTED_STATUSES.has(String(q.status ?? "")),
  ).length;



  const responseSummary =

    isSpecificMode(rfq) && !isSealedMode(rfq) && ["OPEN", "PUBLISHED"].includes(String(rfq.status ?? ""))

      ? {

          invitedVendorCount: invitedCount,

          quotationsSubmittedCount: submittedCount,

        }

      : undefined;



  let vendorOutcome: string | undefined;

  if (rfq.awardedVendorId === vendorId) vendorOutcome = "Awarded";

  else if (String(rfq.status ?? "") === "CANCELLED") vendorOutcome = "Cancelled";

  else if (["AWARDED", "CONTRACTING", "COMPLETED"].includes(String(rfq.status ?? ""))) {

    vendorOutcome = "Not Selected";

  }

  const ownPurchaseOrders = (rfq.purchaseOrders ?? [])
    .filter(
      (po) =>
        po.vendorId === vendorId &&
        VENDOR_VISIBLE_PO_STATUSES.has(String(po.status ?? "")),
    )
    .map((po) => ({
      ...po,
      documents: (po.documents ?? []).filter((doc) =>
        isVendorVisiblePoDocument(doc),
      ),
    }));

  return {

    ...rfq,

    quotations: ownQuotations,

    negotiations: ownNegotiations,

    priceRevisions: (rfq.priceRevisions ?? []).filter(
      (pr) => pr.vendorId === vendorId,
    ),

    bidRankings: [],

    auditLogs: [],

    invitedVendors: (rfq.invitedVendors ?? [])
      .filter((iv) => iv.vendorId === vendorId)
      .map((iv) => ({
        vendorId: iv.vendorId,
      })),

    purchaseOrders: ownPurchaseOrders,

    awardedVendor: rfq.awardedVendorId === vendorId ? rfq.awardedVendor : undefined,

    awardedVendorId: rfq.awardedVendorId === vendorId ? rfq.awardedVendorId : null,

    awardedAmount: rfq.awardedVendorId === vendorId ? rfq.awardedAmount : null,

    budgetAmount: undefined,

    awardNotes: undefined,

    responseSummary,

    vendorOutcome,

  } as T;

}

