import { RFQ_STATUS_META } from "./rfq.js";

/** Shared RFQ type and vendor selection constants — aligned with backend Prisma enums. */

export const RfqType = {
  PUBLIC: "PUBLIC",
  PRIVATE: "PRIVATE",
};

export const VendorSelectionMode = {
  OPEN: "OPEN",
  SPECIFIC: "SPECIFIC",
  CATEGORY: "CATEGORY",
  SEALED: "SEALED",
};

/** UI labels for buyer Create RFQ wizard. */
export const RFQ_TYPES = [
  { value: RfqType.PUBLIC, label: "Public", description: "Visible to all vendors" },
  {
    value: RfqType.PRIVATE,
    label: "Private",
    description: "Only invited vendors can see this RFQ",
  },
];

/** Selection modes returned by options API shape. */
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
];

export function getModesForRfqType(rfqType) {
  return VENDOR_SELECTION_MODES.filter((mode) => mode.rfqType === rfqType);
}

export function isPrivateRfq(rfq) {
  return String(rfq?.rfqType ?? RfqType.PRIVATE).toUpperCase() === RfqType.PRIVATE;
}

export function isSealedMode(rfq) {
  return (
    String(rfq?.vendorSelectionMode ?? "").toUpperCase() ===
      VendorSelectionMode.SEALED || Boolean(rfq?.isBlindBidding)
  );
}

export function isPublicOpenRfq(rfq) {
  return (
    String(rfq?.rfqType ?? "").toUpperCase() === RfqType.PUBLIC &&
    String(rfq?.vendorSelectionMode ?? "").toUpperCase() === VendorSelectionMode.OPEN
  );
}

/** Vendor can see RFQ if public-open or explicitly invited. */
export function visibleToVendor(rfq, vendorId) {
  if (!rfq || !vendorId) return false;
  if (isPublicOpenRfq(rfq)) return true;
  const invited =
    rfq.invitedVendorIds ??
    rfq.invitedVendors?.map((entry) => entry.vendorId ?? entry.vendor?.id) ??
    [];
  return invited.includes(vendorId);
}

/** Buyer can see quote amounts after close (or explicit commercial unseal), never while OPEN. */
export function quotesUnsealedForBuyer(rfq) {
  if (!isSealedMode(rfq)) return true;
  if (rfq?.commercialUnsealedAt) return true;
  return [
    "CLOSED",
    "EVALUATION",
    "NEGOTIATION",
    "FINAL_EVALUATION",
    "AWARD_RECOMMENDATION",
    "RE_EVALUATION",
    "AWARDED",
    "CONTRACTING",
    "COMPLETED",
  ].includes(String(rfq?.status ?? ""));
}

export function vendorOutcomeLabel(rfq, vendorId) {
  if (!rfq || !vendorId) return "Unknown";
  if (rfq.awardedVendorId === vendorId) return "Awarded";
  if (["AWARDED", "CONTRACTING", "COMPLETED"].includes(String(rfq.status ?? ""))) {
    return "Not Selected";
  }
  if (String(rfq.status ?? "") === "CANCELLED") return "Cancelled";
  const meta = RFQ_STATUS_META[rfq.status];
  return meta?.label ?? rfq.status ?? "In Progress";
}
