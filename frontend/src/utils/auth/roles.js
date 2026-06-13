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

export function canCreateRfq(user) {
  const permission = user?.buyerPermission;
  return permission && permission !== "VIEWER";
}

export function canManageRfqLifecycle(user) {
  const permission = user?.buyerPermission;
  return (
    permission === "PROCUREMENT_ADMIN" || permission === "PROCUREMENT_STAFF"
  );
}

export function getSelectedNavKey(pathname, navItems = []) {
  const exact = navItems.find((item) => item.path === pathname);
  if (exact) return exact.path;

  const prefix = navItems.find(
    (item) => item.path !== "/" && pathname.startsWith(`${item.path}/`),
  );
  return prefix?.path ?? pathname;
}
