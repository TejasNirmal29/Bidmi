import { AppError } from "@/middlewares/error.middleware.mts";
import { isBiddingTimerExpired } from "@/modules/shared/lib/bidding-timer.mts";
import type { SubmitQuotationDtoType } from "./dto.mts";

type RfqForQuotationGuard = {
  status: string;
  submissionDeadline: Date | null;
  requireTechnicalBid: boolean;
  lineItems: Array<{ id: string }>;
  biddingTimer?: {
    status: string;
    startedAt: Date | null;
    durationValue: number;
    durationUnit: string;
  } | null;
};

export const PRICE_REVISION_RFQ_STATUSES = [
  "EVALUATION",
  "NEGOTIATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "RE_EVALUATION",
  "CLOSED",
] as const;

export function isPriceRevisionRfqStatus(status: string): boolean {
  return (PRICE_REVISION_RFQ_STATUSES as readonly string[]).includes(status);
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

/** Buyer-requested price revision — vendor may revise commercial pricing after bidding closed. */
export function assertRfqPriceRevisionSubmission(rfq: { status: string }): void {
  if (!isPriceRevisionRfqStatus(rfq.status)) {
    throw new AppError(
      `Revised pricing can only be submitted while the RFQ is under evaluation (current status: ${rfq.status}). If the buyer has already awarded this RFQ, the revision request is no longer valid.`,
      400,
    );
  }
}

export function assertQuotationFinalizePayload(
  rfq: RfqForQuotationGuard,
  dto: SubmitQuotationDtoType,
  existingLineCount: number,
): void {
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

  for (const line of dto.lines) {
    if (line.unitPrice <= 0) {
      throw new AppError(
        "Every line must have a unit price greater than zero",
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

  if (rfq.requireTechnicalBid && dto.isTechnicallyCompliant !== true) {
    throw new AppError(
      "Technical compliance must be confirmed before submitting",
      400,
    );
  }
}
