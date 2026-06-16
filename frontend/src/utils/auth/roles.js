import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

const VENDOR_LOGIN_PATH = "/auth/vendor-login";

export function normalizeRole(role) {
  return role?.toUpperCase?.() ?? null;
}

export function getLoginPathForRole(role) {
  const normalized = normalizeRole(role);
  if (normalized === Constants.Role.VENDOR) return VENDOR_LOGIN_PATH;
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

export function isBuyerViewer(user) {
  return getBuyerPermission(user) === "VIEWER";
}

export function canAdminRfqActions(user) {
  return isBuyerAdmin(user);
}

export function canCreateRfq(user) {
  const permission = getBuyerPermission(user);
  return permission && permission !== "VIEWER";
}

export function canManageRfqLifecycle(user) {
  const permission = getBuyerPermission(user);
  return permission === "PROCUREMENT_ADMIN" || permission === "PROCUREMENT_STAFF";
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

  return items.filter((item) => {
    if (permission === "VIEWER") {
      return ["all-bids", "vendors", "reports", "settings"].includes(item.key);
    }

    if (permission === "PROCUREMENT_STAFF") {
      return !["teamManagement", "audit-logs"].includes(item.key);
    }

    return true;
  });
}

export function getSelectedNavKey(pathname, navItems = []) {
  const exact = navItems.find((item) => item.path === pathname);
  if (exact) return exact.path;

  const prefix = navItems.find(
    (item) => item.path !== "/" && pathname.startsWith(`${item.path}/`),
  );
  return prefix?.path ?? pathname;
}
