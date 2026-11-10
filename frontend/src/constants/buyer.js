import { RFQ_STATUS_META } from "@contracts/rfq";
import { RfqStatus } from "@contracts/enums";

export const RFQ_STATUS = RFQ_STATUS_META;

/** Terminal / archived RFQ statuses shown under Past Bids. */
export const PAST_STATUSES = [
  RfqStatus.COMPLETED,
  RfqStatus.CANCELLED,
];

/** Active lifecycle RFQs — everything not in PAST_STATUSES. */
export const ONGOING_STATUSES = Object.values(RfqStatus).filter(
  (status) => !PAST_STATUSES.includes(status),
);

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
  editBid: (id) => `/buyer/bids/${id}/edit`,
  allBids: "/buyer/all-bids",
  team: "/buyer/team",
  createTeamMember: "/buyer/team/create",
  viewTeamMember: (id) => `/buyer/team/${id}`,
  editTeamMember: (id) => `/buyer/team/${id}/edit`,
  bidDetail: (id) => `/buyer/bids/${id}`,
  purchaseOrders: "/buyer/purchase-orders",
  createLegacyPurchaseOrder: "/buyer/purchase-orders/old/new",
  viewPurchaseOrder: (id) => `/buyer/purchase-orders/${id}`,
  vendors: "/buyer/vendors",
  createVendor: "/buyer/vendors/create",
  viewVendor: (id) => `/buyer/vendors/${id}`,
  editVendor: (id) => `/buyer/vendors/${id}/edit`,
  budgets: "/buyer/budgets",
  createBudget: "/buyer/budgets/create",
  viewBudget: (id) => `/buyer/budgets/${id}`,
  editBudget: (id) => `/buyer/budgets/${id}/edit`,
  reports: "/buyer/reports",
  help: "/buyer/help",
  settings: "/buyer/settings",
  billing: "/buyer/billing",
  auditLogs: "/buyer/audit-logs",
  iravyaProcurement: "/buyer/iravya-procurement",
};

export const BRAND = "#701a40";
export const AUTH_DARK = "#2d0a1a";
