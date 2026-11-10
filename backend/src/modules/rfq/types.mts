// RFQ
// ─────────────────────────────────────────────────────────────────────────────

export interface CreateRfqPayload {
  rfqCode: string;
  organizationId?: string;
  title: string;
  category: string;
  requestingDept: string;
  projectReference?: string;
  currency: string;
  deliveryLocation?: string;
  description?: string;
  termsAndConditions?: string;
  submissionDeadline?: Date;
  expectedDelivery?: Date;
  allowQuotationRevisions: boolean;
  isBlindBidding: boolean;
  allowNegotiations: boolean;
  isMultiRoundNegotiation: boolean;
  negotiationMaxRounds?: number | null;
  requireTechnicalBid?: boolean;
  leaderboardEnabled?: boolean;
  leaderboardShowRank?: boolean;
  leaderboardShowNames?: boolean;
  leaderboardShowPrices?: boolean;
  leaderboardOwnRankOnly?: boolean;
  commercialComparisonMode?: string;
  rfqType: "PUBLIC" | "PRIVATE";
  vendorSelectionMode: "OPEN" | "SPECIFIC" | "CATEGORY" | "SEALED";
  invitedVendorIds: string[];
  budgetAmount: number;
  timerDurationValue?: number;
  timerDurationUnit?: "MINUTES" | "HOURS" | "DAYS";
  lineItems: CreateRfqLineItemPayload[];
  /// Optional attachments bulk-inserted in the same transaction as the RFQ.
  attachments?: CreateRfqAttachmentPayload[];
  documentRequirements?: CreateRfqDocumentRequirementPayload[];
  createdById: string;
  createdBy?: { name?: string };
}

export interface CreateRfqAttachmentPayload {
  fileUrl: string;
  displayName: string;
  documentType: string;
  mimeType?: string;
  fileSizeBytes?: number;
}

export interface CreateRfqDocumentRequirementPayload {
  documentType: string;
  audience: "BUYER_PACKAGE" | "VENDOR_SUBMISSION";
  isRequired: boolean;
  isTechnical: boolean;
  sortOrder: number;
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
  termsAndConditions?: string | null;
  submissionDeadline?: Date;
  expectedDelivery?: Date | null;
  allowQuotationRevisions?: boolean;
  isBlindBidding?: boolean;
  allowNegotiations?: boolean;
  isMultiRoundNegotiation?: boolean;
  negotiationMaxRounds?: number | null;
  requireTechnicalBid?: boolean;
  leaderboardEnabled?: boolean;
  leaderboardShowRank?: boolean;
  leaderboardShowNames?: boolean;
  leaderboardShowPrices?: boolean;
  leaderboardOwnRankOnly?: boolean;
  commercialComparisonMode?: string;
  rfqType?: "PUBLIC" | "PRIVATE";
  vendorSelectionMode?: "OPEN" | "SPECIFIC" | "CATEGORY" | "SEALED";
  invitedVendorIds?: string[];
  budgetAmount?: number | null;
  timerDurationValue?: number;
  timerDurationUnit?: "MINUTES" | "HOURS" | "DAYS";
  lineItems?: CreateRfqLineItemPayload[];
  attachments?: CreateRfqAttachmentPayload[];
  documentRequirements?: CreateRfqDocumentRequirementPayload[];
  /** Internal — restore cancelled RFQ to draft on save. */
  status?: "DRAFT";
}

export interface AwardRfqPayload {
  vendorId: string;
  awardNotes?: string;
  awardedAmount?: number;
}

// ─────────────────────────────────────────────────────────────────────────────
