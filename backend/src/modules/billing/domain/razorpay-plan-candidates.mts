/**
 * Operator-supplied provider plan candidates. These are intentionally separate
 * from the approved commercial policy and cannot enable checkout. Verify the
 * account, mode, amount and interval with explicit external authorization first.
 * Amounts are gross paise; the provider plan amount already includes proposed GST.
 */
export const RAZORPAY_PLAN_CANDIDATES = Object.freeze([
  { key: "BASIC_MONTH", planCode: "BASIC", interval: "MONTH", baseAmountMinor: 2_499_900, proposedTaxMinor: 449_982, grossAmountMinor: 2_949_882, currency: "INR", razorpayPlanId: "plan_UBrGlh4ZKG7pX5", status: "APPROVED_TEST_MODE", application: "BIDMI" },
  { key: "BASIC_YEAR", planCode: "BASIC", interval: "YEAR", baseAmountMinor: 28_498_860, proposedTaxMinor: 5_129_795, grossAmountMinor: 33_628_655, currency: "INR", razorpayPlanId: "plan_UBrGm1b9Xuk8Iw", status: "APPROVED_TEST_MODE", application: "BIDMI" },
  { key: "BUSINESS_MONTH", planCode: "BUSINESS", interval: "MONTH", baseAmountMinor: 4_999_900, proposedTaxMinor: 899_982, grossAmountMinor: 5_899_882, currency: "INR", razorpayPlanId: "plan_UBrGmKMWXgAgdY", status: "APPROVED_TEST_MODE", application: "BIDMI" },
  { key: "BUSINESS_YEAR", planCode: "BUSINESS", interval: "YEAR", baseAmountMinor: 56_998_860, proposedTaxMinor: 10_259_795, grossAmountMinor: 67_258_655, currency: "INR", razorpayPlanId: "plan_UBrGmcWTkILaOv", status: "APPROVED_TEST_MODE", application: "BIDMI" },
  { key: "ENTERPRISE_MONTH", planCode: "ENTERPRISE", interval: "MONTH", baseAmountMinor: 9_999_900, proposedTaxMinor: 1_799_982, grossAmountMinor: 11_799_882, currency: "INR", razorpayPlanId: "plan_UBrGmt3It1tDeM", status: "APPROVED_TEST_MODE", application: "BIDMI" },
  { key: "ENTERPRISE_YEAR", planCode: "ENTERPRISE", interval: "YEAR", baseAmountMinor: 113_998_860, proposedTaxMinor: 20_519_795, grossAmountMinor: 134_518_655, currency: "INR", razorpayPlanId: "plan_UBrGnAdgbQBMPv", status: "APPROVED_TEST_MODE", application: "BIDMI" },
] as const);
