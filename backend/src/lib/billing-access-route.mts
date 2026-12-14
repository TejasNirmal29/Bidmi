import type { Request } from "express";

const ALWAYS_AVAILABLE_AUTH_PATHS = new Set([
  "/api/v1/auth/me",
  "/api/v1/auth/logout",
  "/api/v1/auth/logout-all",
  "/api/v1/auth/change-password",
]);

export function isAvailableWithoutEntitlement(
  req: Pick<Request, "originalUrl"> & Partial<Pick<Request, "method">>,
): boolean {
  const path = new URL(req.originalUrl, "http://localhost").pathname;
  const method = String(req.method ?? "GET").toUpperCase();
  if (path === "/api/v1/feedback" && method === "POST") return true;
  return path === "/api/v1/billing" || path.startsWith("/api/v1/billing/") ||
    ALWAYS_AVAILABLE_AUTH_PATHS.has(path) || path.startsWith("/api/v1/auth/mfa/");
}
