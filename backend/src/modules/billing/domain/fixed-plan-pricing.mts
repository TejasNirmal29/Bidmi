export const FIXED_PAID_PLAN_CODES = ["BASIC", "BUSINESS", "ENTERPRISE"] as const;
export type FixedPaidPlanCode = typeof FIXED_PAID_PLAN_CODES[number];
export type FixedBillingInterval = "MONTH" | "YEAR";

export interface ProposedPlanPrice {
  interval: FixedBillingInterval;
  amountMinor: number;
  currency: "INR";
  displayMode: "FIXED_DRAFT" | "STARTING_AT_DRAFT";
  gstTreatment: "EXCLUDED";
  proposedGstRateBasisPoints: 1_800;
}

export interface FixedPlanProposal {
  code: FixedPaidPlanCode;
  label: string;
  summary: string;
  prices: readonly ProposedPlanPrice[];
}

// Commercial proposals supplied for Phase 58. This is a single server-side source
// used by the authorized admin review API and opt-in local preview only. It never
// approves prices, links Razorpay plans, or enables checkout.
export const ANNUAL_DISCOUNT_BASIS_POINTS = 500;

export function calculateAnnualDiscountedPriceMinor(monthlyAmountMinor: number): number {
  return Math.round(monthlyAmountMinor * 12 * (10_000 - ANNUAL_DISCOUNT_BASIS_POINTS) / 10_000);
}

export const FIXED_PLAN_PRICE_PROPOSALS: readonly FixedPlanProposal[] = [
  {
    code: "BASIC",
    label: "Basic",
    summary: "Starter plan",
    prices: [
      { interval: "MONTH", amountMinor: 2_499_900, currency: "INR", displayMode: "FIXED_DRAFT", gstTreatment: "EXCLUDED", proposedGstRateBasisPoints: 1_800 },
      { interval: "YEAR", amountMinor: 28_498_860, currency: "INR", displayMode: "FIXED_DRAFT", gstTreatment: "EXCLUDED", proposedGstRateBasisPoints: 1_800 },
    ],
  },
  {
    code: "BUSINESS",
    label: "Business",
    summary: "For growing organizations",
    prices: [
      { interval: "MONTH", amountMinor: 4_999_900, currency: "INR", displayMode: "FIXED_DRAFT", gstTreatment: "EXCLUDED", proposedGstRateBasisPoints: 1_800 },
      { interval: "YEAR", amountMinor: 56_998_860, currency: "INR", displayMode: "FIXED_DRAFT", gstTreatment: "EXCLUDED", proposedGstRateBasisPoints: 1_800 },
    ],
  },
  {
    code: "ENTERPRISE",
    label: "Enterprise",
    summary: "Enterprise organization plan",
    prices: [
      { interval: "MONTH", amountMinor: 9_999_900, currency: "INR", displayMode: "FIXED_DRAFT", gstTreatment: "EXCLUDED", proposedGstRateBasisPoints: 1_800 },
      { interval: "YEAR", amountMinor: 113_998_860, currency: "INR", displayMode: "FIXED_DRAFT", gstTreatment: "EXCLUDED", proposedGstRateBasisPoints: 1_800 },
    ],
  },
];

export function isFixedPaidPlanCode(value: string): value is FixedPaidPlanCode {
  return (FIXED_PAID_PLAN_CODES as readonly string[]).includes(value);
}

export function isFixedBillingInterval(value: string): value is FixedBillingInterval {
  return value === "MONTH" || value === "YEAR";
}
