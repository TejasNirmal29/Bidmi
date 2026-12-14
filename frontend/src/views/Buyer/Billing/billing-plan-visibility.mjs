export const CUSTOMER_PLAN_TIER_RANK = Object.freeze({ BASIC: 1, BUSINESS: 2, ENTERPRISE: 3 });

const normalizeCode = (code) => String(code ?? "").toUpperCase();

export function hasActivePaidPeriod(subscription, now = Date.now()) {
  if (subscription?.paidAccessActive !== true) return false;
  const end = subscription.currentPeriodEnd ? Date.parse(subscription.currentPeriodEnd) : null;
  return end == null || !Number.isFinite(end) || end > now;
}

export function visibleCustomerPlans(plans, { currentPlanCode, activePaidPeriod }) {
  const currentRank = CUSTOMER_PLAN_TIER_RANK[normalizeCode(currentPlanCode)] ?? 0;
  return plans.filter((plan) => {
    const rank = CUSTOMER_PLAN_TIER_RANK[normalizeCode(plan?.code)] ?? 0;
    return rank > 0 && (!activePaidPeriod || !currentRank || rank >= currentRank);
  });
}

export function displayIntervalForPlan({ planCode, currentPlanCode, currentInterval, selectedInterval, activePaidPeriod }) {
  // The monthly catalog remains available for higher-tier upgrades, while the
  // current annual plan stays visible without offering an annual-to-monthly change.
  if (activePaidPeriod && normalizeCode(planCode) === normalizeCode(currentPlanCode) &&
      currentInterval === "YEAR" && selectedInterval === "MONTH") return "YEAR";
  return selectedInterval;
}

const CHECKOUT_LIMIT_DEFS = [
  ["employees", "Employees", "maxEmployees", "Deactivate or remove excess employees in Settings", "/buyer/settings"],
  ["superAdmins", "Organization admins", "maxSuperAdmins", "Reduce organization admin seats in Settings", "/buyer/settings"],
  ["vendors", "Vendors", "maxVendors", "Deactivate or remove excess vendors in Vendors", "/buyer/vendors"],
  ["storageUsedMb", "Storage (MB)", "storageMb", "Free up storage by removing unused attachments", "/buyer/settings"],
];

function collectUsageWarnings(usage, limits, defs) {
  if (!usage || !limits) return [];
  return defs.flatMap(([usageKey, label, limitKey, remediationLabel, remediationPath]) => {
    const current = Number(usage[usageKey]);
    const limit = Number(limits[limitKey]);
    if (limits[limitKey] != null && Number.isFinite(current) && Number.isFinite(limit) && current > limit) {
      return [{ label, current, limit, excess: Number((current - limit).toFixed(3)), remediationLabel, remediationPath }];
    }
    return [];
  });
}

export function targetPlanUsageWarnings(usage, limits) {
  return collectUsageWarnings(usage, limits, CHECKOUT_LIMIT_DEFS);
}

export function activePlanUsageWarnings(usage, limits) {
  return collectUsageWarnings(usage, limits, [
    ...CHECKOUT_LIMIT_DEFS,
    ["monthlyBids", "Monthly published RFQs", "monthlyBidLimit", "Wait for the monthly cycle reset or upgrade your plan", "/buyer/billing"],
  ]);
}
