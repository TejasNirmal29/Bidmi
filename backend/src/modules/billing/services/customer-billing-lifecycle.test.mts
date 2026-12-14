import assert from "node:assert/strict";
import test from "node:test";
import { CustomerBillingService } from "./customer-billing.service.mts";

function serviceWithSubscription(subscription: Record<string, unknown>) {
  const repository = {
    getSubscription: async () => ({
      organizationPlan: { code: "BUSINESS", name: "Business", platformAccessUntil: null, billingEnforced: true },
      pendingCheckout: null,
      subscription,
    }),
    getEntitlementEvidence: async () => null,
  };
  return new CustomerBillingService(repository as never, {});
}

test("an elapsed paid period is reported expired even if the provider status row remains active", async () => {
  const service = serviceWithSubscription({
    id: "sub-stale-active", status: "ACTIVE", providerSubscriptionId: "sub_provider",
    currentPeriodStart: new Date(Date.now() - 35 * 86_400_000),
    currentPeriodEnd: new Date(Date.now() - 5 * 86_400_000), trialEndsAt: null,
  });
  const result = await service.getSubscription("org-a", { limit: 1, offset: 0 });
  assert.equal(result?.subscription?.paidAccessActive, false);
  assert.equal(result?.subscription?.paidAccessStatus, "SUBSCRIPTION_EXPIRED");
});

test("an elapsed paid period is reported expired when cancellation is still scheduled locally", async () => {
  const service = serviceWithSubscription({
    id: "sub-stale-cancel", status: "SCHEDULED_CANCELLATION", providerSubscriptionId: "sub_provider",
    cancelAtPeriodEnd: true, currentPeriodStart: new Date(Date.now() - 35 * 86_400_000),
    currentPeriodEnd: new Date(Date.now() - 5 * 86_400_000), trialEndsAt: null,
  });
  const result = await service.getSubscription("org-a", { limit: 1, offset: 0 });
  assert.equal(result?.subscription?.paidAccessStatus, "SUBSCRIPTION_EXPIRED");
});

function catalogPlansFixture() {
  return [
    {
      code: "BASIC", name: "Basic", description: null, supportTier: null, sortOrder: 1, isDefault: true,
      trialDurationDays: 30, trialCatalogAvailable: false, salesAssisted: false, procurement: null,
      currentPlanCode: "BUSINESS", features: {}, limits: {},
      prices: [
        { planPriceId: "p-basic-m", interval: "MONTH" as const, currency: "INR", amountMinor: 1180000, razorpayPlanId: "plan_bm" },
        { planPriceId: "p-basic-y", interval: "YEAR" as const, currency: "INR", amountMinor: 14160000, razorpayPlanId: "plan_by" },
      ],
    },
    {
      code: "BUSINESS", name: "Business", description: null, supportTier: null, sortOrder: 2, isDefault: false,
      trialDurationDays: null, trialCatalogAvailable: false, salesAssisted: false, procurement: null,
      currentPlanCode: "BUSINESS", features: {}, limits: {},
      prices: [
        { planPriceId: "p-biz-m", interval: "MONTH" as const, currency: "INR", amountMinor: 2360000, razorpayPlanId: "plan_zm" },
        { planPriceId: "p-biz-y", interval: "YEAR" as const, currency: "INR", amountMinor: 28320000, razorpayPlanId: "plan_zy" },
      ],
    },
    {
      code: "ENTERPRISE", name: "Enterprise", description: null, supportTier: null, sortOrder: 3, isDefault: false,
      trialDurationDays: null, trialCatalogAvailable: false, salesAssisted: false, procurement: null,
      currentPlanCode: "BUSINESS", features: {}, limits: {},
      prices: [
        { planPriceId: "p-ent-m", interval: "MONTH" as const, currency: "INR", amountMinor: 3540000, razorpayPlanId: "plan_em" },
        { planPriceId: "p-ent-y", interval: "YEAR" as const, currency: "INR", amountMinor: 42480000, razorpayPlanId: "plan_ey" },
      ],
    },
  ];
}

function serviceForListPlans(input: {
  planCode: string;
  interval: "MONTH" | "YEAR" | null;
  paidActive: boolean;
  assignedPlanPrice?: Record<string, unknown> | null;
  hasSubscription?: boolean;
}) {
  const now = Date.now();
  const subscription = input.hasSubscription === false ? null : {
    id: "sub-1",
    status: "ACTIVE",
    planCode: input.planCode,
    interval: input.interval,
    amountMinor: 2360000,
    currency: "INR",
    providerSubscriptionId: "sub_rzp_1",
    currentPeriodStart: new Date(now - 5 * 86_400_000),
    currentPeriodEnd: new Date(now + (input.paidActive ? 25 : -5) * 86_400_000),
    trialEndsAt: null,
  };
  const repository = {
    listCurrentPlans: async () => ({
      currentPlanCode: input.planCode,
      hasBillingCustomer: true,
      plans: catalogPlansFixture(),
    }),
    getSubscription: async () => ({
      organizationPlan: {
        code: input.planCode,
        name: input.planCode,
        assignedPlanPrice: input.assignedPlanPrice ?? null,
        platformAccessUntil: null,
        billingEnforced: true,
      },
      pendingCheckout: null,
      subscription,
    }),
    getEntitlementEvidence: async () => input.paidActive ? {
      organizationStatus: "ACTIVE",
      subscription: {
        status: "ACTIVE",
        syntheticUpgradeVerified: false,
        providerSubscriptionId: "sub_rzp_1",
        currentPeriodStart: new Date(now - 5 * 86_400_000),
        currentPeriodEnd: new Date(now + 25 * 86_400_000),
        trialEndsAt: null,
        createdAt: new Date(now - 5 * 86_400_000),
        price: {
          planCode: input.planCode,
          interval: input.interval ?? "MONTH",
          amountMinor: 2360000,
          currency: "INR",
          razorpayPlanId: "plan_zm",
          approved: true,
          effectiveFrom: new Date(now - 30 * 86_400_000),
          effectiveUntil: null,
        },
        trialCatalog: null,
        entitlementBridgeEnabled: true,
        trialEntitlementBridgeEnabled: false,
        trialCatalogRuntimeEnabled: false,
        successfulPayments: [{
          amountMinor: 2360000,
          currency: "INR",
          providerCreatedAt: new Date(now - 5 * 86_400_000),
          providerPaymentId: "pay_1",
        }],
      },
    } : null,
  };
  const policyJson = JSON.stringify({
    checkoutEnabled: true,
    prices: [
      { planCode: "BASIC", interval: "MONTH", currency: "INR", amountMinor: 1180000, razorpayPlanId: "plan_bm", approved: true, approvalRef: "ref" },
      { planCode: "BUSINESS", interval: "MONTH", currency: "INR", amountMinor: 2360000, razorpayPlanId: "plan_zm", approved: true, approvalRef: "ref" },
      { planCode: "ENTERPRISE", interval: "YEAR", currency: "INR", amountMinor: 42480000, razorpayPlanId: "plan_ey", approved: true, approvalRef: "ref" },
    ],
    intervals: { approved: true, decisionRef: "ref" },
    subscriptionTerm: { approved: true, decisionRef: "ref", cycleCounts: { MONTH: 12, YEAR: 1 } },
    trial: { approved: true, decisionRef: "ref", enabled: false, durationDays: null, perOrganizationLimit: null, paymentMethodRequired: null, postExpiryBehavior: null },
    renewal: { approved: true, decisionRef: "ref", retryAfterDays: [], gracePeriodDays: 0, restriction: "NONE" },
    cancellation: { approved: true, decisionRef: "ref", effectiveTiming: "PERIOD_END", reactivationAllowed: true, retentionDays: null, retentionMode: "SEPARATE_POLICY", retentionPolicyRef: null },
    tax: { approved: true, decisionRef: "ref", pricingMode: "INCLUSIVE", placeOfSupplyRule: "DEFAULT", taxRateSource: "STANDARD", complianceReference: "GST-18" },
    invoice: { approved: true, decisionRef: "ref", issuer: "BID MI", authoritativeDocument: "APPLICATION", numberingPolicy: "SEQ", complianceReference: "INV-001" },
    planChanges: { approved: true, decisionRef: "ref", enabled: true, effectiveTiming: null, prorationTreatment: null, overQuotaHandling: "BLOCK" },
    entitlementActivation: { approved: true, decisionRef: "ref", enabled: true },
    enterpriseSelfService: { approved: true, decisionRef: "ref", enabled: true },
    legacyOrganizationMapping: { approved: false, decisionRef: null },
  });
  return new CustomerBillingService(repository as never, {
    BILLING_MODE: "test",
    BILLING_PROVIDER_MODE: "razorpay_test",
    RAZORPAY_KEY_ID: "rzp_test_123",
    RAZORPAY_KEY_SECRET: "secret_123",
    BILLING_ENTITLEMENT_BRIDGE_ENABLED: "true",
    BILLING_COMMERCIAL_POLICY_JSON: policyJson,
  } as NodeJS.ProcessEnv);
}

test("listPlans hides lower tiers for active Business and Enterprise subscriptions and hides Monthly for active Annual", async () => {
  const biz = await serviceForListPlans({ planCode: "BUSINESS", interval: "MONTH", paidActive: true }).listPlans("org-1");
  assert.deepEqual(biz.plans.map((p) => p.code), ["BUSINESS", "ENTERPRISE"]);

  const ent = await serviceForListPlans({ planCode: "ENTERPRISE", interval: "YEAR", paidActive: true }).listPlans("org-1");
  assert.deepEqual(ent.plans.map((p) => p.code), ["ENTERPRISE"]);
  assert.deepEqual(ent.plans[0]!.prices.map((pr) => pr.interval), ["YEAR"]);
});

test("listPlans shows all public tiers after paid expiry and locks to assigned price before first authorization", async () => {
  const expired = await serviceForListPlans({ planCode: "ENTERPRISE", interval: "YEAR", paidActive: false }).listPlans("org-1");
  assert.deepEqual(expired.plans.map((p) => p.code), ["BASIC", "BUSINESS", "ENTERPRISE"]);

  const assigned = await serviceForListPlans({
    planCode: "BUSINESS",
    interval: null,
    paidActive: false,
    hasSubscription: false,
    assignedPlanPrice: {
      id: "p-biz-y",
      interval: "YEAR",
      amountMinor: 28320000,
      currency: "INR",
      razorpayPlanId: "plan_zy",
      available: true,
    },
  }).listPlans("org-1");
  assert.deepEqual(assigned.plans.map((p) => p.code), ["BUSINESS"]);
  assert.deepEqual(assigned.plans[0]!.prices.map((pr) => pr.interval), ["YEAR"]);
});
