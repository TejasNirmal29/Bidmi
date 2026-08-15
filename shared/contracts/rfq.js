import { RfqStatus } from "./enums.js";

/** RFQ status display metadata shared across buyer and vendor UIs. */
export const RFQ_STATUS_META = {
  [RfqStatus.DRAFT]: { label: "Draft", color: "default" },
  [RfqStatus.PUBLISHED]: { label: "Published", color: "blue" },
  [RfqStatus.CLARIFICATION]: { label: "Clarification", color: "geekblue" },
  [RfqStatus.OPEN]: { label: "Bid Open", color: "green" },
  [RfqStatus.CLOSED]: { label: "Submission Closed", color: "cyan" },
  [RfqStatus.EVALUATION]: { label: "Evaluation", color: "orange" },
  [RfqStatus.NEGOTIATION]: { label: "Negotiation", color: "volcano" },
  [RfqStatus.FINAL_EVALUATION]: { label: "Final Evaluation", color: "gold" },
  [RfqStatus.AWARD_RECOMMENDATION]: {
    label: "Award Recommendation",
    color: "lime",
  },
  [RfqStatus.AWARDED]: { label: "Awarded", color: "purple" },
  [RfqStatus.CONTRACTING]: { label: "Purchase Orders", color: "magenta" },
  [RfqStatus.COMPLETED]: { label: "Completed", color: "success" },
  [RfqStatus.RE_EVALUATION]: { label: "Re-Evaluation", color: "warning" },
  [RfqStatus.CANCELLED]: { label: "Cancelled", color: "red" },
};

/** Purchase order status display metadata. */
export const PO_STATUS_META = {
  DRAFT: { label: "Draft", color: "default" },
  PENDING_APPROVAL: { label: "Pending approval", color: "orange" },
  APPROVED: { label: "PO Ready", color: "gold" },
  ISSUED: { label: "Sent", color: "blue" },
  ACKNOWLEDGED: { label: "Acknowledged", color: "cyan" },
  DELIVERED: { label: "Delivered", color: "success" },
  CANCELLED: { label: "Cancelled", color: "red" },
  SUPERSEDED: { label: "Superseded", color: "default" },
};

/** Quotation status display metadata. */
export const QUOTATION_STATUS_META = {
  DRAFT: { label: "Draft", color: "default" },
  SUBMITTED: { label: "Submitted", color: "blue" },
  REVISED: { label: "Revised", color: "geekblue" },
  WITHDRAWN: { label: "Withdrawn", color: "default" },
};

export const DocumentRequirementAudience = {
  BUYER_PACKAGE: "BUYER_PACKAGE",
  VENDOR_SUBMISSION: "VENDOR_SUBMISSION",
};

/** Create RFQ payload field names — mirrors backend CreateRfqDto. */
export const CREATE_RFQ_FIELDS = [
  "title",
  "category",
  "requestingDept",
  "projectReference",
  "currency",
  "deliveryLocation",
  "description",
  "submissionDeadline",
  "expectedDelivery",
  "rfqType",
  "vendorSelectionMode",
  "allowQuotationRevisions",
  "allowClarifications",
  "isBlindBidding",
  "isMultiRoundNegotiation",
  "negotiationMaxRounds",
  "requireTechnicalBid",
  "technicalScoreWeight",
  "commercialScoreWeight",
  "maxBidRounds",
  "leaderboardEnabled",
  "commercialComparisonMode",
  "invitedVendorIds",
  "lineItems",
  "attachments",
  "documentRequirements",
];

/** Submit quotation payload field names — mirrors backend SubmitQuotationDto. */
export const SUBMIT_QUOTATION_FIELDS = [
  "lines",
  "warrantyMonths",
  "supportMonths",
  "paymentTerms",
  "deliveryLeadDays",
  "quoteValidUntil",
  "commercialRemarks",
  "isTechnicallyCompliant",
  "technicalComplianceNote",
  "asDraft",
];

/** Quotation line fields on submit — per-line commercial precision. */
export const QUOTATION_LINE_FIELDS = [
  "rfqLineItemId",
  "quantity",
  "unitPrice",
  "gstPercent",
  "discountPercent",
  "freightAmount",
  "warrantyMonths",
  "brandOffered",
  "lineRemarks",
];

/** Required on finalize (`asDraft: false`) — enforced server-side. */
export const SUBMIT_QUOTATION_FINALIZE_REQUIRED = [
  "deliveryLeadDays",
  "paymentTerms",
  "lines[].unitPrice",
  "lines[].warrantyMonths",
];

/** Document requirement row shape returned on RFQ detail. */
export const DOCUMENT_REQUIREMENT_FIELDS = [
  "documentType",
  "audience",
  "isRequired",
  "isTechnical",
  "sortOrder",
];

/** RFQ statuses where a vendor may submit buyer-requested price revisions. */
export const PRICE_REVISION_RFQ_STATUSES = [
  "EVALUATION",
  "NEGOTIATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "RE_EVALUATION",
  "CLOSED",
];

export function isPriceRevisionRfqStatus(status) {
  return PRICE_REVISION_RFQ_STATUSES.includes(String(status ?? ""));
}
