export const VendorVerificationStatus = {
  UNVERIFIED: "UNVERIFIED",
  PENDING: "PENDING",
  VERIFIED: "VERIFIED",
  REJECTED: "REJECTED",
};

export const VENDOR_VERIFICATION_META = {
  UNVERIFIED: { label: "Unverified", color: "default" },
  PENDING: { label: "Pending review", color: "processing" },
  VERIFIED: { label: "Verified", color: "success" },
  REJECTED: { label: "Rejected", color: "error" },
};

export const VENDOR_ADDRESS_TYPES = [
  { value: "HEAD_OFFICE", label: "Head Office" },
  { value: "BRANCH", label: "Branch Office" },
  { value: "WAREHOUSE", label: "Warehouse" },
  { value: "FACTORY", label: "Factory" },
];

export const VENDOR_CONTACT_ROLES = [
  { value: "PRIMARY", label: "Primary Contact" },
  { value: "SALES", label: "Sales Contact" },
  { value: "FINANCE", label: "Finance Contact" },
  { value: "OPERATIONS", label: "Operations Contact" },
  { value: "PROCUREMENT", label: "Procurement Contact" },
];

export const VENDOR_DOCUMENT_TYPES = [
  "Company Registration Certificate",
  "GST Certificate",
  "PAN Copy",
  "MSME Certificate",
  "ISO Certificate",
  "Bank Proof",
  "Product Catalog",
  "Other Documents",
];

export const VENDOR_REQUIRED_DOCUMENTS = [
  "Company Registration Certificate",
  "GST Certificate",
  "PAN Copy",
  "Bank Proof",
];

export const VENDOR_BUSINESS_TYPES = [
  "Private Limited",
  "Public Limited",
  "LLP",
  "Partnership",
  "Proprietorship",
  "Government Entity",
  "Other",
];

export const VENDOR_TURNOVER_BANDS = [
  "Under ₹1 Cr",
  "₹1–5 Cr",
  "₹5–25 Cr",
  "₹25–100 Cr",
  "₹100 Cr+",
];

export const VENDOR_PROFILE_SECTIONS = [
  { key: "company", label: "Company Details" },
  { key: "registration", label: "Registration & Compliance" },
  { key: "locations", label: "Locations" },
  { key: "contacts", label: "Contact Persons" },
  { key: "banking", label: "Banking Information" },
  { key: "documents", label: "Vendor Documents" },
  { key: "capabilities", label: "Business Capabilities" },
];
