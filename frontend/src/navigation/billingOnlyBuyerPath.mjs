const BILLING_ONLY_BUYER_PATHS = new Set(["/buyer/billing", "/buyer/help"]);

export function isBillingOnlyBuyerPath(pathname) {
  return BILLING_ONLY_BUYER_PATHS.has(pathname);
}
