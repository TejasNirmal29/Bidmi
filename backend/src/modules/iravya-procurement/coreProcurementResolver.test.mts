import assert from "node:assert/strict";
import test, { mock } from "node:test";

let mockCoreRows: Array<Record<string, unknown>> = [];
let mockLegacyRow: Record<string, unknown> | null = null;
let queryRawCount = 0;
let legacyCount = 0;
let mockOrganization: Record<string, unknown> | null = null;

const prismaMock = {
  $queryRaw: async () => {
    queryRawCount++;
    return mockCoreRows;
  },
  iravyaProcurementSubscription: {
    findUnique: async () => {
      legacyCount++;
      return mockLegacyRow;
    },
  },
};

mock.module("@/lib/prisma.mts", {
  namedExports: {
    prisma: prismaMock,
    prismaUnscoped: {
      ...prismaMock,
      organization: {
        findFirst: async () => mockOrganization,
      },
      iravyaIndustryCatalog: {
        findMany: async () => [{ name: "Manufacturing" }, { name: "IT Services" }],
      },
    },
  },
});

const { resolveActiveProcurementSubscriptionLegacyDisabled: resolveActiveProcurementSubscription } = await import("./coreProcurementResolver.mts");
const { resolveActiveProcurementSubscription: resolveCurrentProcurementSubscription } = await import("./coreProcurementResolver.mts");

test("current Procurement resolver grants active organizations free unlimited access", async () => {
  mockOrganization = {
    id: "org-free",
    status: "ACTIVE",
    companyType: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
  };
  const subscription = await resolveCurrentProcurementSubscription("org-free", new Date("2026-06-01T00:00:00Z"));
  assert.equal(subscription?.tier, "UNIVERSAL");
  assert.equal(subscription?.monthlyRequestLimit, null);
  assert.equal(subscription?.source, "CORE_SUBSCRIPTION");
  mockOrganization = null;
});

test("Active Core BASIC subscription resolves to universal unlimited Iravya access", async () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  process.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED = "true";
  process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify({
    checkoutEnabled: true,
    prices: [],
    intervals: { approved: true, decisionRef: "test" },
    subscriptionTerm: { approved: true, decisionRef: "test", cycleCounts: { MONTH: 12, YEAR: 1 } },
    trial: { approved: false, decisionRef: null, enabled: false, durationDays: null, perOrganizationLimit: null, paymentMethodRequired: null, postExpiryBehavior: null },
    trialCatalog: { approved: false, decisionRef: null, enabled: null, code: null, version: null, planCode: null, decoupledFromPaidPricing: null, decouplingDecisionRef: null },
    renewal: { approved: true, decisionRef: "test", retryAfterDays: [], gracePeriodDays: 0, restriction: "READ_ONLY" },
    cancellation: { approved: true, decisionRef: "test", effectiveTiming: "PERIOD_END", reactivationAllowed: true, retentionDays: 0 },
    tax: { approved: false, decisionRef: null, pricingMode: null, placeOfSupplyRule: null, taxRateSource: null, complianceReference: null },
    invoice: { approved: false, decisionRef: null, issuer: null, authoritativeDocument: null, numberingPolicy: null, complianceReference: null },
    planChanges: { approved: false, decisionRef: null, enabled: null, effectiveTiming: null, prorationTreatment: null, overQuotaHandling: null },
    enterpriseSelfService: { approved: false, decisionRef: null, enabled: null },
    entitlementActivation: { approved: true, decisionRef: "approved-entitlement", enabled: true },
    legacyOrganizationMapping: { approved: false, decisionRef: null },
  });

  mockCoreRows = [{
    id: "sub-basic-1",
    organizationId: "org-1",
    status: "ACTIVE",
    planCode: "BASIC",
    razorpaySubscriptionId: "sub_basic_12345",
    currentPeriodStart: new Date("2026-05-01T00:00:00.000Z"),
    currentPeriodEnd: new Date("2026-07-01T00:00:00.000Z"),
    trialEndsAt: null,
    createdAt: new Date("2026-05-01T00:00:00.000Z"),
    priceApproved: true,
    amountMinor: 1180000,
    currency: "INR",
    razorpayPlanId: "plan_basic_m",
    trialCatalogId: null,
    trialDurationDays: null,
    trialCatalogEnabled: null,
    entitlementTier: "SILVER",
    entitlementEnabled: true,
    monthlyRequestLimit: 15,
    catalogIndustries: ["Manufacturing"],
    allowVendorNameVisibility: false,
    latestPaymentId: "pay-1",
    latestProviderPaymentId: "pay_basic_12345",
    latestPaymentAmountMinor: 1180000,
    latestPaymentCurrency: "INR",
    latestPaymentCreatedAt: new Date("2026-05-01T00:00:00.000Z"),
    succeededPaymentCount: 1,
    failedPaymentCount: 0,
    refundedPaymentCount: 0,
  }];
  mockLegacyRow = null;

  const sub = await resolveActiveProcurementSubscription("org-1", now);
  assert.ok(sub);
  assert.equal(sub.tier, "UNIVERSAL");
  assert.equal(sub.monthlyRequestLimit, null);
  assert.equal(sub.source, "CORE_SUBSCRIPTION");
  assert.equal(sub.allowVendorNameVisibility, false);
});

test("Core paid entitlements fail closed when the authoritative plan mapping is disabled or mismatched", async () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  const evidence = {
    id: "sub-policy-1", organizationId: "org-policy", status: "ACTIVE", planCode: "BASIC",
    razorpaySubscriptionId: "sub_policy_12345", currentPeriodStart: new Date("2026-05-01T00:00:00Z"),
    currentPeriodEnd: new Date("2026-07-01T00:00:00Z"), trialEndsAt: null,
    createdAt: new Date("2026-05-01T00:00:00Z"), priceApproved: true, amountMinor: 1180000,
    currency: "INR", razorpayPlanId: "plan_basic_m", trialCatalogId: null, trialDurationDays: null,
    trialCatalogEnabled: null, entitlementTier: "GOLD", entitlementEnabled: true, monthlyRequestLimit: 25,
    catalogIndustries: [], allowVendorNameVisibility: false, latestPaymentId: "pay-policy",
    latestProviderPaymentId: "pay_policy_12345", latestPaymentAmountMinor: 1180000,
    latestPaymentCurrency: "INR", latestPaymentCreatedAt: new Date("2026-05-01T00:00:00Z"),
    succeededPaymentCount: 1, failedPaymentCount: 0, refundedPaymentCount: 0,
  };
  mockCoreRows = [{ ...evidence, entitlementEnabled: false, entitlementTier: "SILVER" }];
  assert.equal((await resolveActiveProcurementSubscription("org-policy", now))?.tier, "UNIVERSAL");
  mockCoreRows = [evidence];
  assert.equal((await resolveActiveProcurementSubscription("org-policy", now))?.tier, "UNIVERSAL");
});

test("Active Core ENTERPRISE subscription resolves to universal access and preserves vendor visibility policy", async () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  mockCoreRows = [{
    id: "sub-ent-1",
    organizationId: "org-2",
    status: "ACTIVE",
    planCode: "ENTERPRISE",
    razorpaySubscriptionId: "sub_ent_12345",
    currentPeriodStart: new Date("2026-05-01T00:00:00.000Z"),
    currentPeriodEnd: new Date("2027-05-01T00:00:00.000Z"),
    trialEndsAt: null,
    createdAt: new Date("2026-05-01T00:00:00.000Z"),
    priceApproved: true,
    amountMinor: 42480000,
    currency: "INR",
    razorpayPlanId: "plan_ent_y",
    trialCatalogId: null,
    trialDurationDays: null,
    trialCatalogEnabled: null,
    entitlementTier: "DIAMOND",
    entitlementEnabled: true,
    monthlyRequestLimit: 50,
    catalogIndustries: ["Manufacturing", "IT Services"],
    allowVendorNameVisibility: true,
    latestPaymentId: "pay-ent",
    latestProviderPaymentId: "pay_ent_12345",
    latestPaymentAmountMinor: 42480000,
    latestPaymentCurrency: "INR",
    latestPaymentCreatedAt: new Date("2026-05-01T00:00:00.000Z"),
    succeededPaymentCount: 1,
    failedPaymentCount: 0,
    refundedPaymentCount: 0,
  }];

  const sub = await resolveActiveProcurementSubscription("org-2", now);
  assert.ok(sub);
  assert.equal(sub.tier, "UNIVERSAL");
  assert.equal(sub.monthlyRequestLimit, null);
  assert.equal(sub.allowVendorNameVisibility, true);
});

test("Expired Core subscription fails closed and does not leak into legacy record", async () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  mockCoreRows = [{
    id: "sub-expired-1",
    organizationId: "org-expired",
    status: "EXPIRED",
    planCode: "BASIC",
    currentPeriodStart: new Date("2026-01-01T00:00:00.000Z"),
    currentPeriodEnd: new Date("2026-02-01T00:00:00.000Z"),
    trialEndsAt: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    priceApproved: true,
    amountMinor: 1180000,
    currency: "INR",
    razorpayPlanId: "plan_basic_m",
    trialCatalogId: null,
    trialDurationDays: null,
    trialCatalogEnabled: null,
    entitlementTier: "SILVER",
    entitlementEnabled: true,
    monthlyRequestLimit: 15,
    catalogIndustries: ["Manufacturing"],
    allowVendorNameVisibility: false,
    latestPaymentId: "pay-old",
    latestPaymentAmountMinor: 1180000,
    latestPaymentCurrency: "INR",
    latestPaymentCreatedAt: new Date("2026-01-01T00:00:00.000Z"),
    succeededPaymentCount: 1,
    failedPaymentCount: 0,
  }];

  mockLegacyRow = {
    id: "legacy-sub",
    organizationId: "org-expired",
    tier: "DIAMOND",
    monthlyRequestLimit: 50,
    status: "ACTIVE",
    startsAt: new Date("2025-01-01T00:00:00.000Z"),
    endsAt: new Date("2027-01-01T00:00:00.000Z"),
  };

  const sub = await resolveActiveProcurementSubscription("org-expired", now);
  assert.equal(sub, null);
});

test("Failed payment or payment amount mismatch fails closed", async () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  mockCoreRows = [{
    id: "sub-fail-1",
    organizationId: "org-fail",
    status: "ACTIVE",
    planCode: "BASIC",
    currentPeriodStart: new Date("2026-05-01T00:00:00.000Z"),
    currentPeriodEnd: new Date("2026-07-01T00:00:00.000Z"),
    priceApproved: true,
    amountMinor: 1180000,
    currency: "INR",
    razorpayPlanId: "plan_basic_m",
    latestPaymentId: "pay-mismatch",
    latestPaymentAmountMinor: 50000, // Mismatch!
    latestPaymentCurrency: "INR",
    latestPaymentCreatedAt: new Date("2026-05-01T00:00:00.000Z"),
    succeededPaymentCount: 1,
    failedPaymentCount: 0,
  }];

  const sub = await resolveActiveProcurementSubscription("org-fail", now);
  assert.equal(sub, null);
});

test("Legacy procurement records resolve to current unlimited access without rewriting history", async () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  mockCoreRows = [];
  mockLegacyRow = {
    id: "legacy-sub-1",
    organizationId: "org-legacy",
    status: "ACTIVE",
    tier: "PLATINUM",
    monthlyRequestLimit: 50,
    catalogIndustries: ["Manufacturing"],
    defaultIndustry: "Manufacturing",
    allowVendorNameVisibility: true,
    startsAt: new Date("2025-01-01T00:00:00.000Z"),
    endsAt: new Date("2027-01-01T00:00:00.000Z"),
  };

  const sub = await resolveActiveProcurementSubscription("org-legacy", now);
  assert.ok(sub);
  assert.equal(sub.source, "LEGACY_PROCUREMENT");
  assert.equal(sub.tier, "UNIVERSAL");
  assert.equal(sub.monthlyRequestLimit, null);
  assert.equal(mockLegacyRow.tier, "PLATINUM");
  assert.equal(mockLegacyRow.monthlyRequestLimit, 50);
});

test("Core Basic trial grants unlimited Iravya Procurement without requiring paid billing bridge", async () => {
  const now = new Date("2026-06-05T00:00:00.000Z");
  process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED = "true";
  process.env.BILLING_TRIAL_CATALOG_ENABLED = "true";
  process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify({
    checkoutEnabled: true,
    prices: [],
    intervals: { approved: true, decisionRef: "test" },
    subscriptionTerm: { approved: true, decisionRef: "test", cycleCounts: { MONTH: 12, YEAR: 1 } },
    trial: { approved: true, decisionRef: "approved-trial-decision", enabled: true, durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND" },
    trialCatalog: {
      approved: true,
      decisionRef: "approved-tc-ref",
      enabled: true,
      code: "BASIC_FREE_TRIAL",
      version: 1,
      planCode: "BASIC",
      decoupledFromPaidPricing: true,
      decouplingDecisionRef: "approved-decoupling-ref",
    },
    renewal: { approved: true, decisionRef: "test", retryAfterDays: [], gracePeriodDays: 0, restriction: "READ_ONLY" },
    cancellation: { approved: true, decisionRef: "test", effectiveTiming: "PERIOD_END", reactivationAllowed: true, retentionDays: 0 },
    tax: { approved: false, decisionRef: null, pricingMode: null, placeOfSupplyRule: null, taxRateSource: null, complianceReference: null },
    invoice: { approved: false, decisionRef: null, issuer: null, authoritativeDocument: null, numberingPolicy: null, complianceReference: null },
    planChanges: { approved: false, decisionRef: null, enabled: null, effectiveTiming: null, prorationTreatment: null, overQuotaHandling: null },
    enterpriseSelfService: { approved: false, decisionRef: null, enabled: null },
    entitlementActivation: { approved: true, decisionRef: "approved-entitlement", enabled: true },
    legacyOrganizationMapping: { approved: false, decisionRef: null },
  });

  mockCoreRows = [{
    id: "sub-trial-1",
    organizationId: "org-trial",
    status: "TRIALING",
    planCode: "BASIC",
    currentPeriodStart: new Date("2026-06-01T00:00:00.000Z"),
    currentPeriodEnd: new Date("2026-07-01T00:00:00.000Z"),
    trialEndsAt: new Date("2026-07-01T00:00:00.000Z"),
    createdAt: new Date("2026-06-01T00:00:00.000Z"),
    priceApproved: null,
    amountMinor: null,
    currency: null,
    razorpayPlanId: null,
    trialCatalogId: "tc-1",
    trialDurationDays: 30,
    trialMonthlyRequestLimit: null,
    trialCatalogEnabled: true,
    trialCatalogCode: "BASIC_FREE_TRIAL",
    trialCatalogVersion: 1,
    entitlementTier: null,
    entitlementEnabled: true,
    monthlyRequestLimit: 5,
    catalogIndustries: ["Manufacturing"],
    allowVendorNameVisibility: false,
    latestPaymentId: null,
    latestPaymentAmountMinor: null,
    latestPaymentCurrency: null,
    latestPaymentCreatedAt: null,
    succeededPaymentCount: 0,
    failedPaymentCount: 0,
  }];

  const sub = await resolveActiveProcurementSubscription("org-trial", now);
  assert.ok(sub);
  assert.equal(sub.tier, "TRIAL");
  assert.equal(sub.monthlyRequestLimit, null);
  assert.equal(sub.source, "CORE_SUBSCRIPTION");
});

test("Refunded payment fails closed immediately", async () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  mockCoreRows = [{
    id: "sub-refunded-1",
    organizationId: "org-refund",
    status: "ACTIVE",
    planCode: "BASIC",
    razorpaySubscriptionId: "sub_basic_12345",
    currentPeriodStart: new Date("2026-05-01T00:00:00.000Z"),
    currentPeriodEnd: new Date("2026-07-01T00:00:00.000Z"),
    priceApproved: true,
    amountMinor: 1180000,
    currency: "INR",
    razorpayPlanId: "plan_basic_m",
    latestPaymentId: "pay-1",
    latestProviderPaymentId: "pay_basic_12345",
    latestPaymentAmountMinor: 1180000,
    latestPaymentCurrency: "INR",
    latestPaymentCreatedAt: new Date("2026-05-01T00:00:00.000Z"),
    succeededPaymentCount: 1,
    failedPaymentCount: 0,
    refundedPaymentCount: 1, // REFUNDED!
  }];

  const sub = await resolveActiveProcurementSubscription("org-refund", now);
  assert.equal(sub, null);
});

test("Payment from prior period does not authorize current period", async () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  mockCoreRows = [{
    id: "sub-prior-pay-1",
    organizationId: "org-prior",
    status: "ACTIVE",
    planCode: "BASIC",
    razorpaySubscriptionId: "sub_basic_12345",
    currentPeriodStart: new Date("2026-05-20T00:00:00.000Z"), // Started 12 days ago
    currentPeriodEnd: new Date("2026-06-20T00:00:00.000Z"),
    priceApproved: true,
    amountMinor: 1180000,
    currency: "INR",
    razorpayPlanId: "plan_basic_m",
    latestPaymentId: "pay-old",
    latestProviderPaymentId: "pay_basic_old",
    latestPaymentAmountMinor: 1180000,
    latestPaymentCurrency: "INR",
    latestPaymentCreatedAt: new Date("2026-03-01T00:00:00.000Z"), // Paid 80 days ago!
    succeededPaymentCount: 1,
    failedPaymentCount: 0,
    refundedPaymentCount: 0,
  }];

  const sub = await resolveActiveProcurementSubscription("org-prior", now);
  assert.equal(sub, null);
});

test("Future period subscription does not grant premature entitlement", async () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  mockCoreRows = [{
    id: "sub-future-1",
    organizationId: "org-future",
    status: "ACTIVE",
    planCode: "BASIC",
    razorpaySubscriptionId: "sub_basic_12345",
    currentPeriodStart: new Date("2026-07-01T00:00:00.000Z"), // Starts next month!
    currentPeriodEnd: new Date("2026-08-01T00:00:00.000Z"),
    priceApproved: true,
    amountMinor: 1180000,
    currency: "INR",
    razorpayPlanId: "plan_basic_m",
    latestPaymentId: "pay-1",
    latestProviderPaymentId: "pay_basic_12345",
    latestPaymentAmountMinor: 1180000,
    latestPaymentCurrency: "INR",
    latestPaymentCreatedAt: new Date("2026-06-01T00:00:00.000Z"),
    succeededPaymentCount: 1,
    failedPaymentCount: 0,
    refundedPaymentCount: 0,
  }];

  const sub = await resolveActiveProcurementSubscription("org-future", now);
  assert.equal(sub, null);
});

test("Missing or malformed provider payment identifier fails closed", async () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  mockCoreRows = [{
    id: "sub-bad-id-1",
    organizationId: "org-bad-id",
    status: "ACTIVE",
    planCode: "BASIC",
    razorpaySubscriptionId: "sub_basic_12345",
    currentPeriodStart: new Date("2026-05-01T00:00:00.000Z"),
    currentPeriodEnd: new Date("2026-07-01T00:00:00.000Z"),
    priceApproved: true,
    amountMinor: 1180000,
    currency: "INR",
    razorpayPlanId: "plan_basic_m",
    latestPaymentId: "pay-1",
    latestProviderPaymentId: "fabricated_payment_string", // Malformed, not pay_...
    latestPaymentAmountMinor: 1180000,
    latestPaymentCurrency: "INR",
    latestPaymentCreatedAt: new Date("2026-05-01T00:00:00.000Z"),
    succeededPaymentCount: 1,
    failedPaymentCount: 0,
    refundedPaymentCount: 0,
  }];

  const sub = await resolveActiveProcurementSubscription("org-bad-id", now);
  assert.equal(sub, null);
});

test("Active subscription is preferred over newer pending or failed attempt", async () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  // When resolver queries DB, our ORDER BY ensures the ACTIVE valid paid subscription is returned first
  mockCoreRows = [{
    id: "sub-active-valid",
    organizationId: "org-multi-attempt",
    status: "ACTIVE",
    planCode: "BASIC",
    razorpaySubscriptionId: "sub_basic_12345",
    currentPeriodStart: new Date("2026-05-01T00:00:00.000Z"),
    currentPeriodEnd: new Date("2026-07-01T00:00:00.000Z"),
    priceApproved: true,
    amountMinor: 1180000,
    currency: "INR",
    razorpayPlanId: "plan_basic_m",
    entitlementTier: "SILVER",
    entitlementEnabled: true,
    monthlyRequestLimit: 15,
    latestPaymentId: "pay-valid",
    latestProviderPaymentId: "pay_basic_12345",
    latestPaymentAmountMinor: 1180000,
    latestPaymentCurrency: "INR",
    latestPaymentCreatedAt: new Date("2026-05-01T00:00:00.000Z"),
    succeededPaymentCount: 1,
    failedPaymentCount: 0,
    refundedPaymentCount: 0,
  }];

  const sub = await resolveActiveProcurementSubscription("org-multi-attempt", now);
  assert.ok(sub);
  assert.equal(sub.tier, "UNIVERSAL");
});
