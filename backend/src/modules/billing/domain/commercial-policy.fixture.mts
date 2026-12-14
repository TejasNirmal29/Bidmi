import { PENDING_COMMERCIAL_POLICY, type CommercialPolicy } from "./commercial-policy.mts";

export const APPROVED_TEST_COMMERCIAL_POLICY: CommercialPolicy = {
  ...PENDING_COMMERCIAL_POLICY,
  checkoutEnabled: true,
  prices: [{
    planCode: "TEST_ONLY", interval: "MONTH", currency: "INR", amountMinor: 100,
    razorpayPlanId: "plan_test_only", approved: true, approvalRef: "test-fixture-only",
  }],
  intervals: { approved: true, decisionRef: "test-fixture-only" },
  subscriptionTerm: { approved: true, decisionRef: "test-fixture-only", cycleCounts: { MONTH: 1200, YEAR: 100 } },
  trial: {
    approved: true, decisionRef: "test-fixture-only", enabled: true, durationDays: 1,
    perOrganizationLimit: 1, paymentMethodRequired: true, postExpiryBehavior: "READ_ONLY",
  },
  renewal: {
    approved: true, decisionRef: "test-fixture-only", retryAfterDays: [], gracePeriodDays: 0, restriction: "NONE",
  },
  cancellation: {
    approved: true, decisionRef: "test-fixture-only", effectiveTiming: "PERIOD_END",
    reactivationAllowed: true, retentionDays: 1, retentionMode: "FIXED_DAYS", retentionPolicyRef: null,
  },
  tax: {
    approved: true, decisionRef: "test-fixture-only", pricingMode: "EXCLUSIVE",
    placeOfSupplyRule: "test fixture", taxRateSource: "test fixture", complianceReference: "test fixture",
  },
  invoice: {
    approved: true, decisionRef: "test-fixture-only", issuer: "test fixture",
    authoritativeDocument: "APPLICATION", numberingPolicy: "test fixture", complianceReference: "test fixture",
  },
  planChanges: { approved: true, decisionRef: "test-fixture-only", enabled: true, effectiveTiming: "PERIOD_END", prorationTreatment: "NONE", overQuotaHandling: "BLOCK" },
  enterpriseSelfService: { approved: true, decisionRef: "test-fixture-only", enabled: true },
  entitlementActivation: { approved: true, decisionRef: "test-fixture-only", enabled: true },
};
