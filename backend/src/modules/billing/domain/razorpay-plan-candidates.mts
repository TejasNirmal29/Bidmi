/**
 * Operator-supplied provider plan candidates. These are intentionally separate
 * from the approved commercial policy and cannot enable checkout. Verify the
 * account, mode, amount and interval with explicit external authorization first.
 * Amounts are gross paise; the provider plan amount already includes proposed GST.
 */
export const RAZORPAY_PLAN_CANDIDATES = Object.freeze([
  { key: "BASIC_MONTH", planCode: "BASIC", interval: "MONTH", baseAmountMinor: 1_000_000, proposedTaxMinor: 180_000, grossAmountMinor: 1_180_000, currency: "INR", razorpayPlanId: "plan_Tvc4oiPXLmRGAv", status: "UNVERIFIED_CANDIDATE", application: "BIDMI" },
  { key: "BASIC_YEAR", planCode: "BASIC", interval: "YEAR", baseAmountMinor: 12_000_000, proposedTaxMinor: 2_160_000, grossAmountMinor: 14_160_000, currency: "INR", razorpayPlanId: "plan_Tvc75n4yVR7qjF", status: "UNVERIFIED_CANDIDATE", application: "BIDMI" },
  { key: "BUSINESS_MONTH", planCode: "BUSINESS", interval: "MONTH", baseAmountMinor: 2_000_000, proposedTaxMinor: 360_000, grossAmountMinor: 2_360_000, currency: "INR", razorpayPlanId: "plan_Tvc97TN170jln4", status: "UNVERIFIED_CANDIDATE", application: "BIDMI" },
  { key: "BUSINESS_YEAR", planCode: "BUSINESS", interval: "YEAR", baseAmountMinor: 24_000_000, proposedTaxMinor: 4_320_000, grossAmountMinor: 28_320_000, currency: "INR", razorpayPlanId: "plan_TvcBEI2cTJOFAs", status: "UNVERIFIED_CANDIDATE", application: "BIDMI" },
  { key: "ENTERPRISE_MONTH", planCode: "ENTERPRISE", interval: "MONTH", baseAmountMinor: 3_000_000, proposedTaxMinor: 540_000, grossAmountMinor: 3_540_000, currency: "INR", razorpayPlanId: "plan_TvcE02k1frJswL", status: "UNVERIFIED_CANDIDATE", application: "BIDMI" },
  { key: "ENTERPRISE_YEAR", planCode: "ENTERPRISE", interval: "YEAR", baseAmountMinor: 36_000_000, proposedTaxMinor: 6_480_000, grossAmountMinor: 42_480_000, currency: "INR", razorpayPlanId: "plan_TvcGQZNV9Ss9Nc", status: "UNVERIFIED_CANDIDATE", application: "BIDMI" },
] as const);
