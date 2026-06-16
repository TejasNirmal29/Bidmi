/** Static dropdown values for Create RFQ — served via /bid/options/rfq-form. */

export const RFQ_CATEGORIES = [
  "IT Hardware",
  "IT Services",
  "Software",
  "Office Supplies",
  "Logistics",
  "Consulting",
  "Furniture",
  "Marketing",
  "HR Services",
] as const;

export const DEPARTMENTS = [
  "IT",
  "Finance",
  "Admin",
  "Operations",
  "HR",
  "Strategy",
  "Marketing",
  "Procurement",
] as const;

export const CURRENCIES = ["INR", "USD", "EUR", "GBP"] as const;

export const TIMER_UNITS = [
  { value: "HOURS", label: "Hours" },
  { value: "DAYS", label: "Days" },
] as const;

export const UOM_OPTIONS = [
  "Unit",
  "Nos",
  "Set",
  "Kg",
  "Ltr",
  "Box",
  "Lot",
  "Month",
] as const;

export const PAYMENT_TERMS = [
  "Net 15",
  "Net 30",
  "Net 45",
  "Net 60",
  "50% advance, 50% on delivery",
  "100% on delivery",
] as const;

export const PRICE_REVISION_REASONS = [
  "Market price change",
  "Scope clarification",
  "Volume adjustment",
  "Currency fluctuation",
] as const;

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

export const VENDOR_SELECTION_MODES = [
  {
    value: VendorSelectionMode.SPECIFIC,
    label: "Specific vendors",
    description: "Pick vendors from a searchable list",
    rfqType: RfqType.PRIVATE,
    requiresVendorList: true,
  },
  {
    value: VendorSelectionMode.CATEGORY,
    label: "By category",
    description: "Auto-invite vendors matching a supply category",
    rfqType: RfqType.PRIVATE,
    requiresVendorList: true,
  },
  {
    value: VendorSelectionMode.SEALED,
    label: "Sealed bidding",
    description: "Private blind bid — quotes unsealed when RFQ closes",
    rfqType: RfqType.PRIVATE,
    requiresVendorList: true,
  },
  {
    value: VendorSelectionMode.OPEN,
    label: "Open to all",
    description: "All vendors can view and respond",
    rfqType: RfqType.PUBLIC,
    requiresVendorList: false,
  },
] as const;

export function getModesForRfqType(rfqType: string) {
  const normalized = String(rfqType ?? RfqType.PRIVATE).toUpperCase();
  return VENDOR_SELECTION_MODES.filter((mode) => mode.rfqType === normalized);
}

export const BUYER_DOCUMENT_TYPES = [
  "BOQ (Bill of Quantities)",
  "Technical Specifications",
  "Scope of Work",
  "Terms & Conditions",
  "NDA",
  "Drawing / Blueprint",
  "Evaluation Criteria",
  "Addendum / Corrigendum",
  "Meeting Minutes",
  "Award Letter",
  "PO Copy",
] as const;

export const BUYER_DOCUMENT_REQUIRED_DEFAULTS = [
  "BOQ (Bill of Quantities)",
  "Technical Specifications",
] as const;

export const VENDOR_DOCUMENT_TYPES = [
  "Commercial Proposal",
  "Technical Proposal",
  "Compliance Certificate",
  "Company Profile",
  "Product Brochure",
  "Price Breakdown",
  "Other",
] as const;

export const VENDOR_DOCUMENT_REQUIRED_DEFAULTS = [
  "Commercial Proposal",
  "Compliance Certificate",
] as const;

export const DocumentRequirementAudience = {
  BUYER_PACKAGE: "BUYER_PACKAGE",
  VENDOR_SUBMISSION: "VENDOR_SUBMISSION",
} as const;

export function defaultDocumentRequirements(requireTechnicalBid: boolean) {
  const buyer = BUYER_DOCUMENT_TYPES.map((documentType, index) => ({
    documentType,
    audience: DocumentRequirementAudience.BUYER_PACKAGE,
    isRequired: BUYER_DOCUMENT_REQUIRED_DEFAULTS.includes(
      documentType as (typeof BUYER_DOCUMENT_REQUIRED_DEFAULTS)[number],
    ),
    isTechnical: false,
    sortOrder: index,
  }));

  const vendor = VENDOR_DOCUMENT_TYPES.map((documentType, index) => ({
    documentType,
    audience: DocumentRequirementAudience.VENDOR_SUBMISSION,
    isRequired:
      VENDOR_DOCUMENT_REQUIRED_DEFAULTS.includes(
        documentType as (typeof VENDOR_DOCUMENT_REQUIRED_DEFAULTS)[number],
      ) ||
      (requireTechnicalBid && documentType === "Technical Proposal"),
    isTechnical: documentType === "Technical Proposal",
    sortOrder: index,
  }));

  return [...buyer, ...vendor];
}
