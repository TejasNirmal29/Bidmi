/**
 * Operator-supplied provider plan candidates. These are intentionally separate
 * from the approved commercial policy and cannot enable checkout. Verify the
 * account, mode, amount and interval with explicit external authorization first.
 * Amounts are gross paise; the provider plan amount already includes proposed GST.
 */
export const RAZORPAY_PLAN_CANDIDATES = Object.freeze([
  { key: "BASIC_MONTH", planCode: "BASIC", interval: "MONTH", baseAmountMinor: 99_900, proposedTaxMinor: 17_982, grossAmountMinor: 117_882, currency: "INR", razorpayPlanId: "plan_UBsx14TXLdiEdB", status: "APPROVED_TEST_MODE", application: "BIDMI" },
  { key: "BASIC_YEAR", planCode: "BASIC", interval: "YEAR", baseAmountMinor: 1_138_860, proposedTaxMinor: 204_995, grossAmountMinor: 1_343_855, currency: "INR", razorpayPlanId: "plan_UBsx1PPXN830Ht", status: "APPROVED_TEST_MODE", application: "BIDMI" },
  { key: "BUSINESS_MONTH", planCode: "BUSINESS", interval: "MONTH", baseAmountMinor: 249_900, proposedTaxMinor: 44_982, grossAmountMinor: 294_882, currency: "INR", razorpayPlanId: "plan_UBsx1hDQwJCLHh", status: "APPROVED_TEST_MODE", application: "BIDMI" },
  { key: "BUSINESS_YEAR", planCode: "BUSINESS", interval: "YEAR", baseAmountMinor: 2_848_860, proposedTaxMinor: 512_795, grossAmountMinor: 3_361_655, currency: "INR", razorpayPlanId: "plan_UBsx21wFPLFeBr", status: "APPROVED_TEST_MODE", application: "BIDMI" },
  { key: "ENTERPRISE_MONTH", planCode: "ENTERPRISE", interval: "MONTH", baseAmountMinor: 499_900, proposedTaxMinor: 89_982, grossAmountMinor: 589_882, currency: "INR", razorpayPlanId: "plan_UBsx2QyuJCTFt5", status: "APPROVED_TEST_MODE", application: "BIDMI" },
  { key: "ENTERPRISE_YEAR", planCode: "ENTERPRISE", interval: "YEAR", baseAmountMinor: 5_698_860, proposedTaxMinor: 1_025_795, grossAmountMinor: 6_724_655, currency: "INR", razorpayPlanId: "plan_UBsx2m2RpYKPv3", status: "APPROVED_TEST_MODE", application: "BIDMI" },
] as const);
