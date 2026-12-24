/**
 * Resolve the SPA origin used in outbound email links.
 * Deploy may set VENDOR_PORTAL_URL to `…/vendor` — strip that suffix so
 * callers can safely append `/vendor/...` paths without doubling.
 */
export function resolvePortalOrigin(): string {
  const raw = (
    process.env.VENDOR_PORTAL_URL ??
    process.env.FRONTEND_URL ??
    "http://localhost:5173"
  ).trim();
  return raw.replace(/\/vendor\/?$/i, "").replace(/\/$/, "");
}

export function vendorLoginUrl(): string {
  return `${resolvePortalOrigin()}/auth/vendor-login`;
}

export function vendorPortalEntryUrl(isIravyaProcurementOnly = false): string {
  return isIravyaProcurementOnly ? vendorLoginUrl() : `${resolvePortalOrigin()}/vendor/home`;
}

export function vendorBidUrl(rfqId: string): string {
  return `${resolvePortalOrigin()}/vendor/bids/${rfqId}`;
}
