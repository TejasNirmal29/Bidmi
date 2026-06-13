export const RFQ_STATUS = {
  DRAFT: { label: "Draft", color: "default" },
  PUBLISHED: { label: "Published", color: "blue" },
  OPEN: { label: "Open", color: "green" },
  EVALUATION: { label: "Evaluation", color: "orange" },
  AWARDED: { label: "Awarded", color: "purple" },
  CLOSED: { label: "Closed", color: "cyan" },
  CANCELLED: { label: "Cancelled", color: "red" },
};

export const ONGOING_STATUSES = ["DRAFT", "PUBLISHED", "OPEN", "EVALUATION"];
export const PAST_STATUSES = ["AWARDED", "CLOSED", "CANCELLED"];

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
];

export const DEPARTMENTS = [
  "IT",
  "Finance",
  "Admin",
  "Operations",
  "HR",
  "Strategy",
  "Marketing",
  "Procurement",
];

export const CURRENCIES = ["INR", "USD", "EUR", "GBP"];

export const TIMER_UNITS = [
  { value: "HOURS", label: "Hours" },
  { value: "DAYS", label: "Days" },
];

export const UOM_OPTIONS = [
  "Unit",
  "Nos",
  "Set",
  "Kg",
  "Ltr",
  "Box",
  "Lot",
  "Month",
];

export const BUYER_LOGIN_PATH = "/auth/buyer-login";

export const BUYER_ROUTES = {
  home: "/buyer/home",
  createBid: "/buyer/create-bid",
  allBids: "/buyer/all-bids",
  bidDetail: (id) => `/buyer/bids/${id}`,
  vendors: "/buyer/vendors",
  reports: "/buyer/reports",
  settings: "/buyer/settings",
  auditLogs: "/buyer/audit-logs",
};

export const BRAND = "#701a40";
