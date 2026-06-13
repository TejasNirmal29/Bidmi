// src/modules/bid/interface.ts
// ─────────────────────────────────────────────────────────────────────────────
// Internal payload types used between the repository layer and the service
// layer.  These are NOT DTOs (those live in dto.ts) — they are the typed
// contracts for individual repository method calls.
//
// Rules:
//   • No Zod, no HTTP — pure TypeScript interfaces/types
//   • Every field that Prisma will write must be present here (nullable with ?)
//   • Names match exactly what the repository methods accept
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// RFQ
// ─────────────────────────────────────────────────────────────────────────────

export interface CreateRfqPayload {
  rfqCode: string;
  title: string;
  category: string;
  requestingDept: string;
  projectReference?: string;
  currency: string;
  deliveryLocation?: string;
  description?: string;
  submissionDeadline?: Date;
  expectedDelivery?: Date;
  allowQuotationRevisions: boolean;
  allowClarifications: boolean;
  isBlindBidding: boolean;
  isMultiRoundNegotiation: boolean;
  requireTechnicalBid: boolean;
  invitedVendorIds: string[];
  timerDurationValue?: number;
  timerDurationUnit?: "HOURS" | "DAYS";
  lineItems: CreateRfqLineItemPayload[];
  createdById: string;
  createdBy?: { name?: string };
}

export interface CreateRfqLineItemPayload {
  lineCode: string;
  name: string;
  description?: string;
  quantity: number;
  uom: string;
  sortPosition?: number;
}

export interface UpdateRfqPayload {
  title?: string;
  category?: string;
  requestingDept?: string;
  projectReference?: string | null;
  currency?: string;
  deliveryLocation?: string | null;
  description?: string | null;
  submissionDeadline?: Date;
  expectedDelivery?: Date;
  allowQuotationRevisions?: boolean;
  allowClarifications?: boolean;
  isBlindBidding?: boolean;
  isMultiRoundNegotiation?: boolean;
  requireTechnicalBid?: boolean;
}

export interface AwardRfqPayload {
  vendorId: string;
  awardNotes?: string;
}

export interface ReopenBiddingPayload {
  durationValue: number;
  durationUnit: "HOURS" | "DAYS";
}

// ─────────────────────────────────────────────────────────────────────────────
// QUOTATION
// ─────────────────────────────────────────────────────────────────────────────

export interface CreateQuotationPayload {
  rfqId: string;
  vendorId: string;
  lines: QuotationLinePayload[];
  asDraft?: boolean;
  warrantyMonths?: number;
  supportMonths?: number;
  paymentTerms?: string;
  deliveryLeadDays?: number;
  commercialRemarks?: string;
  isTechnicallyCompliant?: boolean;
  technicalComplianceNote?: string;
}

export interface ReviseQuotationPayload {
  lines: QuotationLinePayload[];
  asDraft?: boolean;
  warrantyMonths?: number;
  supportMonths?: number;
  paymentTerms?: string;
  deliveryLeadDays?: number;
  commercialRemarks?: string;
  isTechnicallyCompliant?: boolean;
  technicalComplianceNote?: string;
}

export interface QuotationLinePayload {
  rfqLineItemId: string;
  unitPrice: number;
  gstPercent?: number;
  discountPercent?: number;
  freightAmount?: number;
  deliveryDays?: number;
  lineRemarks?: string;
  quantity: number;
  lineTotal: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// NEGOTIATION
// ─────────────────────────────────────────────────────────────────────────────

export interface SendNegotiationMessagePayload {
  messageText: string;
  attachmentUrl?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// CLARIFICATION
// ─────────────────────────────────────────────────────────────────────────────

export interface AnswerClarificationPayload {
  answerText: string;
  isVisibleToAllVendors?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// PRICE REVISION
// ─────────────────────────────────────────────────────────────────────────────

export interface RequestPriceRevisionPayload {
  vendorId: string;
  requestedById: string;
  reasonText?: string;
  respondBy?: Date;
  internalNote?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// PURCHASE ORDER
// ─────────────────────────────────────────────────────────────────────────────

export interface GeneratePurchaseOrderPayload {
  poCode: string;
  rfqId: string;
  vendorId: string;
  subtotalAmount: number;
  totalGstAmount: number;
  netPayableAmount: number;
  paymentTerms?: string;
  deliveryTerms?: string;
  internalNotes?: string;
  expectedDeliveryDate?: Date;
  lineItems: PoLineItemPayload[];
}

export interface PoLineItemPayload {
  rfqLineItemId?: string;
  itemName: string;
  quantity: number;
  uom: string;
  unitPrice: number;
  gstPercent: number;
  lineTotal: number;
}