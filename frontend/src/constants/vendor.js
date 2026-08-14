export const VENDOR_LOGIN_PATH = "/auth/vendor-login";

/** RFQ statuses where the vendor can still submit or revise a quote. */
export const VENDOR_BIDDING_STATUSES = ["OPEN", "PUBLISHED", "CLARIFICATION"];

/** Terminal RFQ statuses for the vendor Past tab. */
export const VENDOR_PAST_STATUSES = [
  "AWARDED",
  "CONTRACTING",
  "COMPLETED",
  "CANCELLED",
];

export const VENDOR_ROUTES = {
  home: "/vendor/home",
  allBids: "/vendor/all-bids",
  negotiations: "/vendor/negotiations",
  awarded: "/vendor/awarded",
  purchaseOrders: "/vendor/purchase-orders",
  purchaseOrderDetail: (id) => `/vendor/purchase-orders/${id}`,
  bidDetail: (id) => `/vendor/bids/${id}`,
  reports: "/vendor/reports",
  help: "/vendor/help",
  profile: "/vendor/profile",
  settings: "/vendor/settings",
};
