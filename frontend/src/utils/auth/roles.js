import { canEditRfq as isRfqEditable } from "@utils/rfq/lifecycle";
import { BUYER_LOGIN_PATH, BUYER_ROUTES } from "@constants/buyer";
import { VENDOR_ROUTES } from "@constants/vendor";
import Constants from "@constants";

const VENDOR_LOGIN_PATH = "/auth/vendor-login";
const PLATFORM_LOGIN_PATH = "/auth/platform";

export function normalizeRole(role) {
  return role?.toUpperCase?.() ?? null;
}

export function getLoginPathForRole(role) {
  const normalized = normalizeRole(role);
  if (normalized === Constants.Role.VENDOR) return VENDOR_LOGIN_PATH;
  if (normalized === Constants.Role.PLATFORM_SUPER_ADMIN) return PLATFORM_LOGIN_PATH;
  return BUYER_LOGIN_PATH;
}

/** Portal home for an authenticated role (prefer over login on wrong-role redirects). */
export function getHomePathForRole(role) {
  const normalized = normalizeRole(role);
  if (normalized === Constants.Role.VENDOR) return VENDOR_ROUTES.home;
  if (normalized === Constants.Role.BUYER) return BUYER_ROUTES.home;
  if (normalized === Constants.Role.PLATFORM_SUPER_ADMIN) {
    return Constants.Paths.PLATFORM_HOME;
  }
  return BUYER_LOGIN_PATH;
}

export function getNavRoleFromUser(user) {
  const normalized = normalizeRole(user?.role);
  if (normalized === Constants.Role.VENDOR) return "vendor";
  if (normalized === Constants.Role.BUYER) return "buyer";
  if (normalized === Constants.Role.PLATFORM_SUPER_ADMIN) return "platform";
  return null;
}

export function getSettingsPathForUser(user) {
  const navRole = getNavRoleFromUser(user);
  if (navRole === "vendor") return "/vendor/settings";
  if (navRole === "buyer") return "/buyer/settings";
  if (navRole === "platform") return Constants.Paths.PLATFORM_SETTINGS;
  return BUYER_LOGIN_PATH;
}

/** JWT / session plan feature flags (camelCase). Fail-closed when claims missing. */
export function hasPlanFeature(user, key) {
  if (!key) return true;
  const features = user?.features;
  if (!features || typeof features !== "object") return false;
  return features[key] === true;
}

export function getBuyerPermission(user) {
  return user?.buyerPermission ?? null;
}

export function isBuyerAdmin(user) {
  return getBuyerPermission(user) === "PROCUREMENT_ADMIN";
}

export function isBuyerStaff(user) {
  return getBuyerPermission(user) === "PROCUREMENT_STAFF";
}

export function canAdminRfqActions(user) {
  return isBuyerAdmin(user);
}

export function canCreateRfq(user) {
  return isBuyerAdmin(user) || isBuyerStaff(user);
}

/** Exports (Excel/CSV) match write permission — viewers are read-only. */
export function canExport(user) {
  return canCreateRfq(user);
}

export function canManageRfqLifecycle(user) {
  return canCreateRfq(user);
}

/** Editable RFQ: draft or cancelled (cancelled saves restore to draft). */
export function canEditRfq(user, rfq) {
  if (!rfq || !isRfqEditable(rfq.status)) return false;
  if (!canCreateRfq(user)) return false;
  if (isBuyerAdmin(user)) return true;
  const uid = user?.id ?? user?.sub;
  return Boolean(uid && rfq.createdById === uid);
}

/** @deprecated use canEditRfq */
export function canEditDraftRfq(user, rfq) {
  return canEditRfq(user, rfq);
}

export function canManageVendors(user) {
  return canCreateRfq(user);
}

export function canAccessTeamManagement(user) {
  return isBuyerAdmin(user);
}

export function canAccessSettings(user) {
  return normalizeRole(user?.role) === "BUYER";
}

export function canManageMfaPolicy(user) {
  return isBuyerAdmin(user);
}

export function canAccessAuditLogs(user) {
  return isBuyerAdmin(user);
}

const BUYER_NAV_FEATURE_KEYS = {
  "create-bid": "rfq",
  "all-bids": "rfq",
  vendors: "vendorPortal",
  "purchase-orders": "purchaseOrders",
  budgetary: "budget",
  reports: "advancedAnalytics",
  "audit-logs": "auditLogs",
};

const VENDOR_NAV_FEATURE_KEYS = {
  "all-bids": "rfq",
  awarded: "rfq",
  negotiations: "negotiations",
  "purchase-orders": "purchaseOrders",
  reports: "advancedAnalytics",
};

/** Filter buyer home nav cards by role and plan features. */
export function filterBuyerNavItems(items = [], user) {
  const permission = getBuyerPermission(user);
  const hidden = new Set();

  if (permission === "PROCUREMENT_STAFF" || permission === "VIEWER") {
    hidden.add("teamManagement");
    hidden.add("audit-logs");
  }
  if (permission === "VIEWER") {
    hidden.add("create-bid");
  }

  return items.filter((item) => {
    if (hidden.has(item.key)) return false;
    const featureKey = item.featureKey ?? BUYER_NAV_FEATURE_KEYS[item.key];
    if (featureKey && !hasPlanFeature(user, featureKey)) return false;
    return true;
  }).map((item) => ({
    ...item,
    pages: (item.pages ?? []).filter((page) => {
      if (page.requiresBuyerAdmin && !isBuyerAdmin(user)) return false;
      if (page.requiresRfqCreate && !canCreateRfq(user)) return false;
      if (page.featureKey && !hasPlanFeature(user, page.featureKey)) return false;
      return true;
    }),
  }));
}

/** Filter vendor home nav cards by plan features. */
export function filterVendorNavItems(items = [], user) {
  return items.filter((item) => {
    const featureKey = item.featureKey ?? VENDOR_NAV_FEATURE_KEYS[item.key];
    if (featureKey && !hasPlanFeature(user, featureKey)) return false;
    return true;
  }).map((item) => ({ ...item, pages: item.pages ?? [] }));
}

export function getSelectedNavKey(pathname, navItems = []) {
  const exact = navItems.find((item) => item.path === pathname);
  if (exact) return exact.path;

  const prefix = navItems.find(
    (item) => item.path !== "/" && pathname.startsWith(`${item.path}/`),
  );
  return prefix?.path ?? pathname;
}
