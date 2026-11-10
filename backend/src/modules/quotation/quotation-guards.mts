import { AppError } from "@/middlewares/error.middleware.mts";
import { isBiddingTimerExpired } from "@/modules/shared/lib/bidding-timer.mts";
import { vendorCanAccessRfq } from "@/modules/shared/lib/rfq-visibility.mts";
import type { SubmitQuotationDtoType } from "./dto.mts";

type RfqForQuotationGuard = {
  status: string;
  submissionDeadline: Date | null;
  requireTechnicalBid: boolean;
  commercialComparisonMode?: string | null;
  lineItems: Array<{ id: string; quantity?: number | string | { toString(): string } }>;
  biddingTimer?: {
    status: string;
    startedAt: Date | null;
    durationValue: number;
    durationUnit: string;
  } | null;
};

export const PRICE_REVISION_RFQ_STATUSES = ["OPEN"] as const;

export function isPriceRevisionRfqStatus(status: string): boolean {
  return (PRICE_REVISION_RFQ_STATUSES as readonly string[]).includes(status);
}

export function assertVendorMayAccessQuotationRfq(
  rfq: {
    id?: string;
    organizationId: string | null;
    status: string;
    rfqType?: string | null;
    vendorSelectionMode?: string | null;
    invitedVendors?: Array<{ vendorId: string }>;
  },
  vendorId: string,
  vendorOrganizationId?: string | null,
): void {
  if (!vendorCanAccessRfq(rfq, vendorId, vendorOrganizationId)) {
    throw new AppError("Forbidden: you are not invited to this RFQ", 403);
  }
}

export function assertPriceRevisionMustBeFinal(
  submissionAccess: "open" | "price_revision",
  asDraft: boolean,
): void {
  if (submissionAccess === "price_revision" && asDraft) {
    throw new AppError(
      "Submit revised pricing in one step; draft saves are unavailable while responding to a buyer price revision",
      400,
    );
  }
}

export function assertRfqAcceptingQuotations(rfq: RfqForQuotationGuard): void {
  if (rfq.status !== "OPEN") {
    throw new AppError(
      "Quotations can only be submitted while the RFQ is OPEN",
      400,
    );
  }

  const now = new Date();
  if (rfq.submissionDeadline && now > rfq.submissionDeadline) {
    throw new AppError("The submission deadline for this RFQ has passed", 400);
  }

  if (
    rfq.biddingTimer &&
    isBiddingTimerExpired(rfq.biddingTimer, now)
  ) {
    throw new AppError("The bidding timer for this RFQ has expired", 400);
  }
}

/** Buyer-offered price — vendor may requote while bidding is still open. */
export function assertRfqPriceRevisionSubmission(rfq: { status: string }): void {
  if (!isPriceRevisionRfqStatus(rfq.status)) {
    throw new AppError(
      "Revised pricing can only be submitted while bidding is open",
      400,
    );
  }
}

export function assertQuotationFinalizePayload(
  rfq: RfqForQuotationGuard,
  dto: SubmitQuotationDtoType,
  existingLineCount: number,
): void {
  const pricingMode = rfq.commercialComparisonMode ?? "GRAND_TOTAL";
  const includesFreight =
    pricingMode === "GRAND_TOTAL" || pricingMode === "LANDED_COST";

  if (dto.deliveryLeadDays == null || dto.deliveryLeadDays < 1) {
    throw new AppError(
      "Overall delivery lead time (days) is required to submit",
      400,
    );
  }

  if (!dto.paymentTerms?.trim()) {
    throw new AppError("Payment terms are required to submit", 400);
  }

  if (dto.quoteValidUntil && new Date(dto.quoteValidUntil) <= new Date()) {
    throw new AppError("Quote validity date must be in the future", 400);
  }

  const rfqLineIds = rfq.lineItems.map((li) => li.id);
  const payloadLineIds = new Set(dto.lines.map((l) => l.rfqLineItemId));

  for (const lineId of rfqLineIds) {
    if (!payloadLineIds.has(lineId)) {
      throw new AppError(
        "Every RFQ line must be priced before submitting",
        400,
      );
    }
  }

  const requestedById = new Map(
    rfq.lineItems.map((li) => [li.id, Number(li.quantity)]),
  );

  for (const line of dto.lines) {
    if (line.unitPrice <= 0) {
      throw new AppError(
        "Every line must have a unit price greater than zero",
        400,
      );
    }

    const freightProvided = line.freightAmount !== undefined;
    if (includesFreight && !freightProvided) {
      throw new AppError(
        "Freight amount is required for this pricing basis",
        400,
      );
    }
    if (!includesFreight && freightProvided) {
      throw new AppError(
        "Freight amount must not be provided for this pricing basis",
        400,
      );
    }

    const requested = requestedById.get(line.rfqLineItemId);
    const requestedQty = Number(requested ?? 0);
    const quantity = line.quantity ?? requestedQty ?? 0;
    if (!(quantity > 0)) {
      throw new AppError(
        "Every line must include available quantity greater than zero",
        400,
      );
    }
    if (requestedQty > 0 && Number(quantity) > requestedQty) {
      throw new AppError(
        "Available quantity cannot exceed the requested quantity for an item",
        400,
      );
    }
    if (line.warrantyMonths == null || line.warrantyMonths < 1) {
      throw new AppError(
        "Every line must include warranty (months) of at least 1",
        400,
      );
    }
  }

  if (rfqLineIds.length > 0 && dto.lines.length === 0 && existingLineCount === 0) {
    throw new AppError(
      "Quotation must include priced lines before submitting",
      400,
    );
  }

}
