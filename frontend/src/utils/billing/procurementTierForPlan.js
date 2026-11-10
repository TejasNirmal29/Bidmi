/**
 * Informational Core-plan bundle mapping. This does not grant Procurement
 * authorization; the existing Procurement subscription/entitlement remains
 * authoritative until an approved migration changes that contract.
 */
export const PROCUREMENT_TIER_BY_CORE_PLAN = Object.freeze({
  TRIAL: "TRIAL",
  BASIC: "SILVER",
  BUSINESS: "GOLD",
  ENTERPRISE: "DIAMOND",
});

export function getPlannedProcurementTier(planCode) {
  if (typeof planCode !== "string") return null;
  return PROCUREMENT_TIER_BY_CORE_PLAN[planCode.trim().toUpperCase()] ?? null;
}
