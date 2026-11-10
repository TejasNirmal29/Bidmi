export const REQUIRED_PLAN_MAPPINGS = Object.freeze([
  { key: "BASIC_MONTH", planCode: "BASIC", interval: "MONTH" },
  { key: "BASIC_YEAR", planCode: "BASIC", interval: "YEAR" },
  { key: "BUSINESS_MONTH", planCode: "BUSINESS", interval: "MONTH" },
  { key: "BUSINESS_YEAR", planCode: "BUSINESS", interval: "YEAR" },
  { key: "ENTERPRISE_MONTH", planCode: "ENTERPRISE", interval: "MONTH" },
  { key: "ENTERPRISE_YEAR", planCode: "ENTERPRISE", interval: "YEAR" },
] as const);

export function planMappingBlockers(prices: readonly {
  planCode: string;
  interval: string;
  razorpayPlanId: string;
  approved: boolean;
  approvalRef: string | null;
}[]): string[] {
  const blockers: string[] = [];
  const ids = new Set<string>();
  for (const mapping of REQUIRED_PLAN_MAPPINGS) {
    const found = prices.filter((price) => price.planCode === mapping.planCode && price.interval === mapping.interval);
    if (found.length !== 1) {
      blockers.push(`${mapping.key} must have exactly one approved provider mapping`);
      continue;
    }
    const price = found[0]!;
    if (!price.approved || !price.approvalRef?.trim() || !/^plan_[A-Za-z0-9_-]+$/.test(price.razorpayPlanId)) {
      blockers.push(`${mapping.key} approval or Razorpay Plan ID is missing or invalid`);
    }
    if (ids.has(price.razorpayPlanId)) blockers.push("Razorpay Plan IDs must be unique across all six mappings");
    ids.add(price.razorpayPlanId);
  }
  if (prices.length !== REQUIRED_PLAN_MAPPINGS.length) blockers.push("Commercial policy must contain exactly the six required plan mappings");
  return [...new Set(blockers)];
}
