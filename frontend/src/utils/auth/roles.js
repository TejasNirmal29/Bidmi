import { canEditRfq as isRfqEditable } from "@utils/rfq/lifecycle";
import  { BUYER_LOGIN_PATH, BUYER_ROUTES } from "@constants/buyer";
import { VENDOR_ROUTES } from "@constants/vendor";
import Constants from "@constants";

const VENDOR_LOGIN_PATH = "/auth/vendor-login";

export function normalizeRole(role) {
  return role?.toUpperCase?.() ?? null;
}

export function getLoginPathForRole(role) {
  const normalized = normalizeRole(role);
  if (normalized === Constants.Role.VENDOR) return VENDOR_LOGIN_PATH;
  return BUYER_LOGIN_PATH;
}

/** Portal home for an authenticated role (prefer over login on wrong-role redirects). */
export function getHomePathForRole(role) {
  const normalized = normalizeRole(role);
  if (normalized === Constants.Role.VENDOR) return VENDOR_ROUTES.home;
  if (normalized === Constants.Role.BUYER) return BUYER_ROUTES.home;
  return BUYER_LOGIN_PATH;
}

export function getNavRoleFromUser(user) {
  const normalized = normalizeRole(user?.role);
  if (normalized === Constants.Role.VENDOR) return "vendor";
  if (normalized === Constants.Role.BUYER) return "buyer";
  return null;
}

export function getSettingsPathForUser(user) {
  const navRole = getNavRoleFromUser(user);
  if (navRole === "vendor") return "/vendor/settings";
  if (navRole === "buyer") return "/buyer/settings";
  return BUYER_LOGIN_PATH;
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

/** Filter buyer home nav cards by role. */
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
  if (!hidden.size) return items;
  return items.filter((item) => !hidden.has(item.key));
}

export function getSelectedNavKey(pathname, navItems = []) {
  const exact = navItems.find((item) => item.path === pathname);
  if (exact) return exact.path;

  const prefix = navItems.find(
    (item) => item.path !== "/" && pathname.startsWith(`${item.path}/`),
  );
  return prefix?.path ?? pathname;
}
