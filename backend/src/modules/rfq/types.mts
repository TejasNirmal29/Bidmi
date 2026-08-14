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
  negotiationMaxRounds?: number;
  requireTechnicalBid: boolean;
  technicalScoreWeight?: number;
  commercialScoreWeight?: number;
  maxBidRounds?: number;
  leaderboardEnabled?: boolean;
  commercialComparisonMode?: string;
  rfqType: "PUBLIC" | "PRIVATE";
  vendorSelectionMode: "OPEN" | "SPECIFIC" | "CATEGORY" | "SEALED";
  invitedVendorIds: string[];
  budgetAmount: number;
  timerDurationValue?: number;
  timerDurationUnit?: "HOURS" | "DAYS";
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
  submissionDeadline?: Date;
  expectedDelivery?: Date;
  allowQuotationRevisions?: boolean;
  allowClarifications?: boolean;
  isBlindBidding?: boolean;
  isMultiRoundNegotiation?: boolean;
  negotiationMaxRounds?: number | null;
  requireTechnicalBid?: boolean;
  technicalScoreWeight?: number;
  commercialScoreWeight?: number;
  maxBidRounds?: number | null;
  leaderboardEnabled?: boolean;
  commercialComparisonMode?: string;
  rfqType?: "PUBLIC" | "PRIVATE";
  vendorSelectionMode?: "OPEN" | "SPECIFIC" | "CATEGORY" | "SEALED";
  invitedVendorIds?: string[];
  budgetAmount?: number | null;
  timerDurationValue?: number;
  timerDurationUnit?: "HOURS" | "DAYS";
  lineItems?: CreateRfqLineItemPayload[];
  attachments?: CreateRfqAttachmentPayload[];
  documentRequirements?: CreateRfqDocumentRequirementPayload[];
}

export interface AwardRfqPayload {
  vendorId: string;
  awardNotes?: string;
  awardedAmount?: number;
}

export interface ReopenBiddingPayload {
  durationValue: number;
  durationUnit: "HOURS" | "DAYS";
  isBafoRound?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
