import type { Request } from "express";

const ALWAYS_AVAILABLE_AUTH_PATHS = new Set([
  "/api/v1/auth/me",
  "/api/v1/auth/logout",
  "/api/v1/auth/logout-all",
  "/api/v1/auth/change-password",
]);

export function isAvailableWithoutEntitlement(req: Pick<Request, "originalUrl">): boolean {
  const path = new URL(req.originalUrl, "http://localhost").pathname;
  return path === "/api/v1/billing" || path.startsWith("/api/v1/billing/") ||
    ALWAYS_AVAILABLE_AUTH_PATHS.has(path) || path.startsWith("/api/v1/auth/mfa/");
}
