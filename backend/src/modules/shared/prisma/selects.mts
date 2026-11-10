// Shared Prisma select fragments used across domain repositories.

export const VENDOR_SUMMARY_SELECT = {
  id: true,
  organizationId: true,
  vendorCode: true,
  tradingName: true,
  primaryEmail: true,
  supplyCategories: true,
  logoUrl: true,
  rating: true,
} as const;

export const LINE_ITEM_SELECT = {
  id: true,
  rfqId: true,
  lineCode: true,
  name: true,
  description: true,
  quantity: true,
  uom: true,
  sortPosition: true,
} as const;

export const QUOTATION_LINE_SELECT = {
  id: true,
  quotationId: true,
  rfqLineItemId: true,
  quantity: true,
  unitPrice: true,
  gstPercent: true,
  discountPercent: true,
  freightAmount: true,
  lineTotal: true,
  warrantyMonths: true,
  brandOffered: true,
  lineRemarks: true,
  rfqLineItem: { select: LINE_ITEM_SELECT },
} as const;

export const QUOTATION_DOCUMENT_SELECT = {
  id: true,
  documentType: true,
  displayName: true,
  fileUrl: true,
  fileSizeBytes: true,
  mimeType: true,
  uploadedAt: true,
  isTechnical: true,
  uploadedByUserId: true,
  version: true,
  replacedById: true,
  checksum: true,
} as const;

export const QUOTATION_SELECT = {
  id: true,
  quotationCode: true,
  rfqId: true,
  vendorId: true,
  version: true,
  status: true,
  subtotalAmount: true,
  totalGstAmount: true,
  grandTotal: true,
  warrantyMonths: true,
  supportMonths: true,
  paymentTerms: true,
  deliveryLeadDays: true,
  quoteValidUntil: true,
  commercialRemarks: true,
  isTechnicallyCompliant: true,
  technicalComplianceNote: true,
  submittedAt: true,
  createdAt: true,
  updatedAt: true,
  vendor: { select: VENDOR_SUMMARY_SELECT },
  lines: {
    select: QUOTATION_LINE_SELECT,
    orderBy: { rfqLineItem: { sortPosition: "asc" as const } },
  },
  documents: {
    where: { replacedById: null },
    select: QUOTATION_DOCUMENT_SELECT,
    orderBy: { uploadedAt: "desc" as const },
  },
  snapshots: {
    select: {
      id: true,
      version: true,
      status: true,
      grandTotal: true,
      capturedAt: true,
    },
    orderBy: { version: "desc" as const },
    take: 3,
  },
} as const;

/** Quotation shape embedded in RFQ detail — omits snapshot history for payload size. */
export const QUOTATION_IN_RFQ_SELECT = {
  id: true,
  quotationCode: true,
  rfqId: true,
  vendorId: true,
  version: true,
  status: true,
  subtotalAmount: true,
  totalGstAmount: true,
  grandTotal: true,
  warrantyMonths: true,
  supportMonths: true,
  paymentTerms: true,
  deliveryLeadDays: true,
  quoteValidUntil: true,
  commercialRemarks: true,
  isTechnicallyCompliant: true,
  technicalComplianceNote: true,
  submittedAt: true,
  createdAt: true,
  updatedAt: true,
  vendor: { select: VENDOR_SUMMARY_SELECT },
  lines: {
    select: QUOTATION_LINE_SELECT,
    orderBy: { rfqLineItem: { sortPosition: "asc" as const } },
  },
  documents: {
    where: { replacedById: null },
    select: QUOTATION_DOCUMENT_SELECT,
    orderBy: { uploadedAt: "desc" as const },
  },
} as const;

export const TIMER_SELECT = {
  id: true,
  rfqId: true,
  startedAt: true,
  durationValue: true,
  durationUnit: true,
  status: true,
  pausedAt: true,
  closedAt: true,
  expiresAt: true,
} as const;

export const DOCUMENT_FILE_SELECT = {
  id: true,
  documentType: true,
  displayName: true,
  fileUrl: true,
  fileSizeBytes: true,
  mimeType: true,
  uploadedAt: true,
  sendToVendor: true,
} as const;

export const NEGOTIATION_MESSAGE_SELECT = {
  id: true,
  negotiationId: true,
  authorType: true,
  authorUserId: true,
  messageText: true,
  attachmentUrl: true,
  sentAt: true,
  authorUser: { select: { id: true, name: true } },
} as const;

/** Cap chat history per request to avoid OOM on long threads. */
export const NEGOTIATION_MESSAGE_TAKE = 200;
export const NEGOTIATION_INBOX_TAKE = 150;

export const NEGOTIATION_THREAD_SELECT = {
  id: true,
  organizationId: true,
  rfqId: true,
  vendorId: true,
  roundNumber: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  vendor: { select: VENDOR_SUMMARY_SELECT },
  _count: { select: { messages: true } },
  messages: {
    select: NEGOTIATION_MESSAGE_SELECT,
    orderBy: { sentAt: "asc" as const },
    take: NEGOTIATION_MESSAGE_TAKE,
  },
} as const;

/** Embedded on RFQ detail — metadata only; chat loads via /negotiations. */
export const NEGOTIATION_SUMMARY_SELECT = {
  id: true,
  organizationId: true,
  rfqId: true,
  vendorId: true,
  roundNumber: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  vendor: { select: VENDOR_SUMMARY_SELECT },
  _count: { select: { messages: true } },
} as const;

export const NEGOTIATION_WITH_RFQ_SELECT = {
  id: true,
  rfqId: true,
  vendorId: true,
  roundNumber: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  vendor: { select: VENDOR_SUMMARY_SELECT },
  _count: { select: { messages: true } },
  messages: {
    select: NEGOTIATION_MESSAGE_SELECT,
    orderBy: { sentAt: "asc" as const },
    take: NEGOTIATION_MESSAGE_TAKE,
  },
  rfq: {
    select: {
      id: true,
      rfqCode: true,
      title: true,
      status: true,
      currency: true,
      allowNegotiations: true,
      isMultiRoundNegotiation: true,
      negotiationMaxRounds: true,
    },
  },
} as const;

export const RFQ_DETAIL_SELECT = {
  id: true,
  organizationId: true,
  rfqCode: true,
  title: true,
  category: true,
  requestingDept: true,
  projectReference: true,
  currency: true,
  deliveryLocation: true,
  description: true,
  termsAndConditions: true,
  publishedAt: true,
  submissionDeadline: true,
  expectedDelivery: true,
  awardedAt: true,
  status: true,
  rfqType: true,
  vendorSelectionMode: true,
  allowQuotationRevisions: true,
  isBlindBidding: true,
  allowNegotiations: true,
  isMultiRoundNegotiation: true,
  negotiationMaxRounds: true,
  requireTechnicalBid: true,
  commercialUnsealedAt: true,
  awardedVendorId: true,
  awardedAmount: true,
  budgetAmount: true,
  awardNotes: true,
  evaluationCompletedAt: true,
  rankingsApprovedAt: true,
  rankingsApprovedById: true,
  rankingsPublishedAt: true,
  leaderboardEnabled: true,
  leaderboardShowRank: true,
  leaderboardShowNames: true,
  leaderboardShowPrices: true,
  leaderboardOwnRankOnly: true,
  commercialComparisonMode: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  createdBy: { select: { id: true, name: true, email: true } },
  awardedVendor: { select: VENDOR_SUMMARY_SELECT },
  lineItems: {
    select: LINE_ITEM_SELECT,
    orderBy: { sortPosition: "asc" as const },
  },
  attachments: {
    select: {
      id: true,
      documentType: true,
      displayName: true,
      fileUrl: true,
      fileSizeBytes: true,
      mimeType: true,
      uploadedAt: true,
    },
  },
  documentRequirements: {
    select: {
      id: true,
      audience: true,
      documentType: true,
      isRequired: true,
      isTechnical: true,
      sortOrder: true,
    },
    orderBy: { sortOrder: "asc" as const },
  },
  invitedVendors: {
    select: {
      vendorId: true,
      invitedAt: true,
      firstViewedAt: true,
      vendor: { select: VENDOR_SUMMARY_SELECT },
    },
  },
  quotations: {
    select: QUOTATION_IN_RFQ_SELECT,
  },
  negotiations: {
    select: NEGOTIATION_SUMMARY_SELECT,
  },
  priceRevisions: {
    select: {
      id: true,
      vendorId: true,
      status: true,
      reasonText: true,
      offeredAmount: true,
      respondBy: true,
      requestedAt: true,
      vendor: { select: VENDOR_SUMMARY_SELECT },
    },
    orderBy: { requestedAt: "desc" as const },
  },
  bidRankings: {
    select: {
      id: true,
      vendorId: true,
      rankLabel: true,
      rankPosition: true,
      quotedAmount: true,
      deliveryDays: true,
      warrantyMonths: true,
      evaluationNotes: true,
      status: true,
      buyerRemarks: true,
      rejectionReason: true,
      disqualifyReason: true,
      overrideReason: true,
      isOverridden: true,
      publishedAt: true,
    },
    orderBy: { rankPosition: "asc" as const },
  },
  biddingTimer: { select: TIMER_SELECT },
  purchaseOrders: {
    select: {
      id: true,
      poCode: true,
      vendorId: true,
      netPayableAmount: true,
      status: true,
      issuedAt: true,
      createdAt: true,
      vendor: { select: VENDOR_SUMMARY_SELECT },
      documents: {
        select: DOCUMENT_FILE_SELECT,
        orderBy: { uploadedAt: "desc" as const },
      },
    },
  },
} as const;

/** Map quotation line payload to Prisma create input. */
export function mapLinesToCreate(
  lines: Array<{
    rfqLineItemId: string;
    quantity: number;
    unitPrice: number;
    gstPercent?: number;
    discountPercent?: number;
    freightAmount?: number;
    lineTotal: number;
    warrantyMonths?: number;
    brandOffered?: string;
    lineRemarks?: string;
  }>,
) {
  return lines.map((l) => ({
    rfqLineItemId: l.rfqLineItemId,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    gstPercent: l.gstPercent ?? 18,
    discountPercent: l.discountPercent ?? 0,
    freightAmount: l.freightAmount ?? 0,
    lineTotal: l.lineTotal,
    warrantyMonths: l.warrantyMonths,
    brandOffered: l.brandOffered?.trim() || undefined,
    lineRemarks: l.lineRemarks,
  }));
}

export const VENDOR_PICKER_SELECT = {
  id: true,
  vendorCode: true,
  tradingName: true,
  supplyCategories: true,
} as const;

export const VENDOR_LIST_SELECT = {
  id: true,
  organizationId: true,
  isIravyaProcurementOnly: true,
  vendorCode: true,
  tradingName: true,
  legalName: true,
  primaryEmail: true,
  secondaryEmail: true,
  primaryContactName: true,
  primaryPhone: true,
  supplyCategories: true,
  city: true,
  state: true,
  website: true,
  addressLine1: true,
  bankName: true,
  bankAccountHolder: true,
  bankAccountNumber: true,
  bankIfscCode: true,
  bankBranchName: true,
  bankSwiftCode: true,
  gstNumber: true,
  panNumber: true,
  rating: true,
  cumulativePoValue: true,
  totalPoCount: true,
  certifications: true,
  annualTurnoverBand: true,
  status: true,
  _count: { select: { members: true } },
} as const;

export const VENDOR_PROFILE_SELECT = {
  id: true,
  vendorCode: true,
  tradingName: true,
  legalName: true,
  gstNumber: true,
  panNumber: true,
  supplyCategories: true,
  website: true,
  description: true,
  primaryContactName: true,
  primaryEmail: true,
  secondaryEmail: true,
  primaryPhone: true,
  addressLine1: true,
  addressLine2: true,
  city: true,
  state: true,
  pincode: true,
  country: true,
  corporateEmail: true,
  bankName: true,
  bankAccountNumber: true,
  bankIfscCode: true,
  bankAccountHolder: true,
  bankBranchName: true,
  bankSwiftCode: true,
  annualTurnoverBand: true,
  certifications: true,
  establishedYear: true,
  employeeCount: true,
  logoUrl: true,
  bannerUrl: true,
  verificationStatus: true,
  verifiedAt: true,
  businessType: true,
  cinNumber: true,
  msmeNumber: true,
  taxRegistrationDetails: true,
  otherRegistrations: true,
  productCategories: true,
  servicesOffered: true,
  brands: true,
  manufacturingCapabilities: true,
  deliveryRegions: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  addresses: {
    orderBy: [{ isPrimary: "desc" as const }, { createdAt: "asc" as const }],
  },
  contacts: {
    orderBy: [{ isPrimary: "desc" as const }, { createdAt: "asc" as const }],
  },
  documents: {
    orderBy: { uploadedAt: "desc" as const },
  },
};
