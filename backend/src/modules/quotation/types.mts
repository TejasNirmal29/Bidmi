// QUOTATION
// ─────────────────────────────────────────────────────────────────────────────

export interface CreateQuotationPayload {
  rfqId: string;
  vendorId: string;
  bidRoundNumber?: number;
  lines: QuotationLinePayload[];
  asDraft?: boolean;
  warrantyMonths?: number;
  supportMonths?: number;
  paymentTerms?: string;
  deliveryLeadDays?: number;
  quoteValidUntil?: Date;
  commercialRemarks?: string;
  isTechnicallyCompliant?: boolean;
  technicalComplianceNote?: string;
}

export interface ReviseQuotationPayload {
  lines: QuotationLinePayload[];
  asDraft?: boolean;
  currentStatus?: string;
  warrantyMonths?: number;
  supportMonths?: number;
  paymentTerms?: string;
  deliveryLeadDays?: number;
  quoteValidUntil?: Date;
  commercialRemarks?: string;
  isTechnicallyCompliant?: boolean;
  technicalComplianceNote?: string;
}

export interface QuotationLinePayload {
  rfqLineItemId: string;
  quantity: number;
  unitPrice: number;
  gstPercent?: number;
  discountPercent?: number;
  freightAmount?: number;
  warrantyMonths?: number;
  brandOffered?: string;
  lineRemarks?: string;
  lineTotal: number;
}

// ─────────────────────────────────────────────────────────────────────────────
