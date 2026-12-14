export type CustomerPlanChangeDirection =
  | "NO_CHANGE"
  | "TIER_UPGRADE"
  | "ANNUAL_COMMITMENT_UPGRADE"
  | "DOWNGRADE";

const PLAN_TIER_RANK: Record<string, number> = {
  BASIC: 1,
  BUSINESS: 2,
  ENTERPRISE: 3,
};

/**
 * Active paid subscriptions are upgrade-only. The only same-tier interval
 * change permitted is Monthly → Annual; Annual → Monthly waits until the
 * organization has ended its current term and chooses a new subscription.
 */
export function classifyCustomerPlanChange(input: {
  currentPlanCode: string;
  targetPlanCode: string;
  currentInterval: "MONTH" | "YEAR" | null;
  targetInterval: "MONTH" | "YEAR";
  currentAmountMinor?: number | null;
  targetAmountMinor?: number | null;
}): CustomerPlanChangeDirection {
  const currentCode = input.currentPlanCode.toUpperCase();
  const targetCode = input.targetPlanCode.toUpperCase();
  if (currentCode === targetCode) {
    if (input.currentInterval === input.targetInterval) return "NO_CHANGE";
    if (input.currentInterval === "MONTH" && input.targetInterval === "YEAR") return "ANNUAL_COMMITMENT_UPGRADE";
    return "DOWNGRADE";
  }

  const currentRank = PLAN_TIER_RANK[currentCode];
  const targetRank = PLAN_TIER_RANK[targetCode];
  if (currentRank != null && targetRank != null) {
    return targetRank > currentRank ? "TIER_UPGRADE" : "DOWNGRADE";
  }

  // Preserve compatibility with any existing non-standard public catalog
  // entries while ensuring a lower priced target cannot be scheduled.
  if (input.currentAmountMinor != null && input.targetAmountMinor != null &&
      input.targetAmountMinor < input.currentAmountMinor) return "DOWNGRADE";
  return "TIER_UPGRADE";
}

export function customerPlanChangeBlocker(direction: CustomerPlanChangeDirection): string | null {
  if (direction === "DOWNGRADE") {
    return "Active paid subscriptions are upgrade-only. Cancel auto-renewal, keep access through the paid period, then choose the lower plan after the subscription ends.";
  }
  if (direction === "NO_CHANGE") return "The organization already has this plan and billing interval.";
  return null;
}
