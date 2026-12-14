import assert from "node:assert/strict";
import { test } from "node:test";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { CustomerBillingService } from "./customer-billing.service.mts";

const price = {
  planPriceId: "internal-price-id",
  interval: "MONTH" as const,
  currency: "INR",
  amountMinor: 12_500,
  razorpayPlanId: "provider-plan-id",
};

function setup({ policy = APPROVED_TEST_COMMERCIAL_POLICY, customer = true, trialCatalogAvailable = false, contactSalesUrl = undefined as string | undefined, enterprisePrices = [] as typeof price[], envOverrides = {} as NodeJS.ProcessEnv, manualCheckoutEnabled = true, taxInvoicePathReady = true } = {}) {
  const catalog = {
      currentPlanCode: "BASIC",
      hasBillingCustomer: customer,
      plans: [{
        code: "BASIC", name: "Basic", description: null, sortOrder: 1, isDefault: true, trialDurationDays: 30, salesAssisted: false, procurement: { enabled: true, tier: "SILVER", offerTiers: ["L1"] },
        trialCatalogAvailable,
        currentPlanCode: "BASIC", features: { featureRfq: true },
        limits: { maxVendors: 5, maxSuperAdmins: 1, maxEmployees: 5, storageMb: 100 },
        prices: [price],
      }, {
        code: "ENTERPRISE", name: "Enterprise", description: null, sortOrder: 3, isDefault: false, trialDurationDays: null, salesAssisted: true, procurement: { enabled: true, tier: "DIAMOND", offerTiers: ["L1", "L2", "L3"] },
        trialCatalogAvailable: false,
        currentPlanCode: "BASIC", features: {},
        limits: { maxVendors: null, maxSuperAdmins: null, maxEmployees: null, storageMb: null },
        prices: enterprisePrices,
      }],
    };
  const repository = {
    listCurrentPlans: async () => catalog,
    listPublicPlans: async () => ({ ...catalog, currentPlanCode: "", hasBillingCustomer: false }),
    getSubscription: async () => null,
  };
  const env: NodeJS.ProcessEnv = {
    BILLING_PROVIDER_MODE: "razorpay_test",
    BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "true",
    BILLING_RAZORPAY_TEST_APPROVED: "true",
    BILLING_RAZORPAY_TEST_APPROVAL_REF: "approved-test-only",
    BILLING_ENTITLEMENT_BRIDGE_ENABLED: "true",
    RAZORPAY_KEY_ID: "rzp_test_public",
    RAZORPAY_KEY_SECRET: "test-secret",
    BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify(policy),
    BILLING_ENTERPRISE_CONTACT_SALES_URL: contactSalesUrl,
    ...envOverrides,
  };
  return new CustomerBillingService(repository as never, env, async () => manualCheckoutEnabled, taxInvoicePathReady);
}

test("plan catalog exposes only database prices matching approved server policy", async () => {
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [{ ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode: "BASIC", amountMinor: price.amountMinor, razorpayPlanId: price.razorpayPlanId }],
  };
  const result = await setup({ policy }).listPlans("organization-a");
  const basic = result.plans.find((plan) => plan.code === "BASIC");
  assert.equal(result.currentPlanCode, "BASIC");
  assert.equal(result.checkoutAvailable, true);
  assert.deepEqual(result.capabilities, {
    checkout: true,
    trial: false,
    planChanges: true,
    cancellation: true,
    paymentRetries: false,
    paymentMethodUpdates: false,
    manualRenewal: true,
  });
  assert.deepEqual(basic?.prices, [{ interval: "MONTH", currency: "INR", amountMinor: 12_500, razorpayPlanId: "provider-plan-id", checkoutAvailable: true, taxRateBasisPoints: null, taxInclusive: false }]);
  assert.equal(result.plans.find((plan) => plan.code === "ENTERPRISE")?.contactSales, false);
  assert.equal(result.trial, null, "the public catalog must not advertise a trial unless its built-in catalog row is available");
});

test("customer catalog advertises direct subscription changes, cancellation, and renewal", async () => {
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [{ ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode: "BASIC", amountMinor: price.amountMinor, razorpayPlanId: price.razorpayPlanId }],
  };
  const result = await setup({ policy }).listPlans("organization-a");
  assert.equal(result.capabilities.checkout, true);
  assert.equal(result.capabilities.planChanges, true);
  assert.equal(result.capabilities.cancellation, true);
  assert.equal(result.capabilities.paymentRetries, false);
  assert.equal(result.capabilities.paymentMethodUpdates, false);
  assert.equal(result.capabilities.manualRenewal, true);
});

test("plan catalog attaches approved inclusive GST metadata when tax policy is INCLUSIVE and approved", async () => {
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    tax: {
      approved: true,
      decisionRef: "tax-decision-123",
      pricingMode: "INCLUSIVE" as const,
      placeOfSupplyRule: "place-of-supply-rule",
      taxRateSource: "finance-tax-rule",
      complianceReference: "gst-compliance-ref",
    },
    prices: [{ ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode: "BASIC", amountMinor: price.amountMinor, razorpayPlanId: price.razorpayPlanId }],
  };
  const result = await setup({ policy }).listPlans("organization-a");
  const basic = result.plans.find((plan) => plan.code === "BASIC");
  assert.deepEqual(basic?.prices, [{
    interval: "MONTH",
    currency: "INR",
    amountMinor: 12_500,
    razorpayPlanId: "provider-plan-id",
    checkoutAvailable: true,
    taxRateBasisPoints: 1800,
    taxInclusive: true,
  }]);
  assert.equal(result.commercialTerms.tax?.pricingMode, "INCLUSIVE");
  assert.equal(result.commercialTerms.invoice?.approved, true);
});

test("a missing customer mapping blocks checkout but separate commercial approval does not", async () => {
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [{ ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode: "BASIC", amountMinor: price.amountMinor, razorpayPlanId: price.razorpayPlanId }],
  };
  const noMapping = await setup({ policy, customer: false }).listPlans("organization-a");
  assert.equal(noMapping.checkoutAvailable, false);
  assert.equal(noMapping.plans[0]?.prices[0]?.checkoutAvailable, false);

  const unapproved = await setup({ policy: { ...policy, checkoutEnabled: false } }).listPlans("organization-a");
  assert.equal(unapproved.checkoutAvailable, true);
  assert.equal(unapproved.plans.find((plan) => plan.code === "BASIC")?.prices[0]?.checkoutAvailable, true);
  assert.deepEqual(unapproved.policyBlockers, []);
  assert.equal(JSON.stringify(unapproved.policyBlockers).includes("BILLING_"), false);
});

test("approved trial catalog is independent of paid prices and never enables checkout in disabled mode", async () => {
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    checkoutEnabled: false,
    prices: [],
    trial: { approved: true, decisionRef: "synthetic-trial", policyVersion: "trial-v1", enabled: true, durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND" as const },
    entitlementActivation: { approved: true, decisionRef: "synthetic-entitlement", enabled: true },
    trialCatalog: { approved: true, decisionRef: "synthetic-catalog", enabled: true, code: "BASIC_FREE_TRIAL", version: 1, planCode: "BASIC" as const, decoupledFromPaidPricing: true, decouplingDecisionRef: "synthetic-decoupling" },
  };
  const result = await setup({ policy, trialCatalogAvailable: true, envOverrides: { BILLING_MODE: "disabled", BILLING_PROVIDER_MODE: "disabled", BILLING_TRIAL_CATALOG_ENABLED: "true" } }).listPlans("organization-a");
  assert.equal(result.checkoutAvailable, false);
  assert.equal(result.plans.find((plan) => plan.code === "BASIC")?.prices.length, 1);
  assert.equal(result.plans.find((plan) => plan.code === "BASIC")?.prices[0]?.checkoutAvailable, false);
  assert.equal(result.plans.find((plan) => plan.code === "BASIC")?.trialAvailable, true);
  assert.equal(result.capabilities.trial, true);
});

test("checkout does not depend on a separate platform manual-enable toggle", async () => {
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [{ ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode: "BASIC", amountMinor: price.amountMinor, razorpayPlanId: price.razorpayPlanId }],
  };
  const result = await setup({ policy, manualCheckoutEnabled: false }).listPlans("organization-a");
  assert.equal(result.checkoutAvailable, true);
  assert.equal(result.plans.find((plan) => plan.code === "BASIC")?.prices[0]?.checkoutAvailable, true);
});

test("buyer checkout does not wait for a separate invoice-readiness approval", async () => {
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [{ ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode: "BASIC", amountMinor: price.amountMinor, razorpayPlanId: price.razorpayPlanId }],
  };
  const result = await setup({ policy, taxInvoicePathReady: false }).listPlans("organization-a");
  assert.equal(result.checkoutAvailable, true);
  assert.equal(result.plans.find((plan) => plan.code === "BASIC")?.prices[0]?.checkoutAvailable, true);
});

test("Enterprise keeps its configured fixed price and does not expose a contact-sales action", async () => {
  const https = await setup({ contactSalesUrl: "https://example.invalid/contact" }).listPlans("organization-a");
  assert.equal(https.plans.find((plan) => plan.code === "ENTERPRISE")?.contactSales, false);
  assert.equal(https.plans.find((plan) => plan.code === "ENTERPRISE")?.contactSalesUrl, null);
  const unsafe = await setup({ contactSalesUrl: "javascript:alert(1)" }).listPlans("organization-a");
  assert.equal(unsafe.plans.find((plan) => plan.code === "ENTERPRISE")?.contactSalesUrl, null);
});

test("public catalog returns only approved prices and never leaks provider price identifiers", async () => {
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [{ ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode: "BASIC", amountMinor: price.amountMinor, razorpayPlanId: price.razorpayPlanId }],
  };
  const result = await setup({ policy }).listPublicPlans();
  const basic = result.plans.find((plan) => plan.code === "BASIC");
  assert.deepEqual(basic?.prices, [{ interval: "MONTH", currency: "INR", amountMinor: 12_500, taxRateBasisPoints: null, taxInclusive: false, checkoutEligible: true }]);
  assert.deepEqual(result.availableIntervals, ["MONTH"]);
  assert.equal("currentPlanCode" in result, false);
  assert.equal("razorpayPlanId" in (basic?.prices[0] ?? {}), false);
  assert.equal(result.checkoutReady, true);
});

test("public catalog uses the published provider-linked catalog without a separate approval bridge", async () => {
  const pending = await setup({ policy: { ...APPROVED_TEST_COMMERCIAL_POLICY, checkoutEnabled: false, prices: [] } }).listPublicPlans();
  assert.deepEqual(pending.availableIntervals, ["MONTH"]);
  assert.equal(pending.checkoutReady, true);
  assert.equal(pending.plans.find((plan) => plan.code === "BASIC")?.prices.length, 1);
  assert.deepEqual(pending.policyBlockers, []);
});

test("development catalog shows active database prices without exposing draft payloads", async () => {
  const policy = { ...APPROVED_TEST_COMMERCIAL_POLICY, checkoutEnabled: false, prices: [] };
  const result = await setup({ policy, envOverrides: { NODE_ENV: "development" } }).listPublicPlans();
  const basic = result.plans.find((plan) => plan.code === "BASIC");
  const enterprise = result.plans.find((plan) => plan.code === "ENTERPRISE");
  assert.equal(basic?.planDefinitionConfigured, true);
  assert.deepEqual(basic?.prices, [{ interval: "MONTH", currency: "INR", amountMinor: 12_500, taxRateBasisPoints: null, taxInclusive: false, checkoutEligible: true }]);
  assert.deepEqual(enterprise?.prices, []);
  assert.equal(result.checkoutReady, true);
  assert.deepEqual(result.policyBlockers, []);
  assert.equal("draftPrices" in (basic ?? {}), false);
});

test("production public catalog shows active prices and ignores draft preview requests", async () => {
  const result = await setup({
    policy: { ...APPROVED_TEST_COMMERCIAL_POLICY, checkoutEnabled: false, prices: [] },
    envOverrides: { NODE_ENV: "production", BILLING_DRAFT_PRICE_PREVIEW_ENABLED: "true" },
  }).listPublicPlans();
  assert.equal("draftPrices" in (result.plans.find((plan) => plan.code === "BASIC") ?? {}), false);
  assert.deepEqual(result.availableIntervals, ["MONTH"]);
  assert.equal(result.checkoutReady, true);
});

test("public catalog reflects only existing database plans without invented placeholders", async () => {
  const repository = {
    listPublicPlans: async () => ({
      currentPlanCode: "",
      hasBillingCustomer: false,
      plans: [
        { code: "BUSINESS", name: "Business", description: null, supportTier: "48h", sortOrder: 1, currentPlanCode: null, features: { featureRfq: true, featurePurchaseOrders: false, featureMfa: false }, limits: { maxVendors: 1000, maxSuperAdmins: 2, maxEmployees: 10, storageMb: 51200 }, prices: [] },
        { code: "ENTERPRISE", name: "Enterprise", description: null, supportTier: "8x5", sortOrder: 2, currentPlanCode: null, features: { featureRfq: true, featurePurchaseOrders: true, featureMfa: true }, limits: { maxVendors: null, maxSuperAdmins: null, maxEmployees: null, storageMb: null }, prices: [] },
      ],
    }),
  };
  const result = await new CustomerBillingService(repository as never, { NODE_ENV: "production" }).listPublicPlans();
  assert.deepEqual(result.plans.map((plan) => plan.code), ["BUSINESS", "ENTERPRISE"]);
  const business = result.plans.find((plan) => plan.code === "BUSINESS");
  assert.equal(business?.supportTier, null);
  assert.deepEqual(business?.limits, { maxVendors: null, maxSuperAdmins: 2, maxEmployees: 5, monthlyBidLimit: 500, storageMb: null });
  assert.equal(business?.features.featureRfq, true);
  assert.equal(business?.features.featurePurchaseOrders, false);
  assert.equal(business?.features.featureMfa, false);
  assert.equal(business?.features.featureWhiteLabel, false);
  assert.equal(business?.procurement?.tier, "UNIVERSAL");
  assert.equal(business?.procurement?.monthlyRequestLimit, null);
  assert.deepEqual(business?.procurement?.offerTiers, ["L1", "L2", "L3"]);
  const enterprise = result.plans.find((plan) => plan.code === "ENTERPRISE");
  assert.equal(enterprise?.supportTier, null);
  assert.equal(enterprise?.limits.monthlyBidLimit, null);
  assert.equal(enterprise?.limits.storageMb, null);
});

test("Enterprise remains a fixed-price plan when self-service policy is disabled", async () => {
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    enterpriseSelfService: { ...APPROVED_TEST_COMMERCIAL_POLICY.enterpriseSelfService, enabled: false },
    prices: [
      ...APPROVED_TEST_COMMERCIAL_POLICY.prices,
      { ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode: "ENTERPRISE", amountMinor: price.amountMinor, razorpayPlanId: price.razorpayPlanId },
    ],
  };
  const service = setup({ policy, enterprisePrices: [price] });
  const result = await service.listPlans("organization-a");
  const enterprise = result.plans.find((plan) => plan.code === "ENTERPRISE");
  assert.equal(enterprise?.prices.length, 1);
  assert.equal(enterprise?.contactSales, false);
  assert.equal(enterprise?.enterpriseCheckoutMode, "FIXED_PRICE");
});

test("public Enterprise catalog keeps fixed pricing without a contact-sales action", async () => {
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    enterpriseSelfService: { ...APPROVED_TEST_COMMERCIAL_POLICY.enterpriseSelfService, enabled: false },
    prices: [...APPROVED_TEST_COMMERCIAL_POLICY.prices, { ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode: "ENTERPRISE", amountMinor: price.amountMinor, razorpayPlanId: price.razorpayPlanId }],
  };
  const result = await setup({ policy, enterprisePrices: [price] }).listPublicPlans();
  const enterprise = result.plans.find((plan) => plan.code === "ENTERPRISE");
  assert.equal(enterprise?.contactSales, false);
  assert.equal(enterprise?.prices.length, 1);
});

test("buyer subscription summary separates provider state from verified paid-access status", async () => {
  const now = new Date();
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [{ ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode: "BASIC", amountMinor: price.amountMinor, razorpayPlanId: price.razorpayPlanId }],
  };
  const current = {
    organizationPlan: { code: "BUSINESS", name: "Business" },
    subscription: { id: "subscription-a", status: "ACTIVE", providerStatus: "active", paymentStatus: "FAILED", planCode: "BASIC", interval: "MONTH" as const },
    history: { items: [], total: 0, limit: 20, offset: 0 },
    pendingOperations: [],
  };
  const evidence = {
    organizationStatus: "ACTIVE" as const,
    subscription: {
      status: "ACTIVE" as const,
      providerSubscriptionId: "sub_verified_a",
      currentPeriodStart: new Date(now.getTime() - 60_000),
      currentPeriodEnd: new Date(now.getTime() + 86_400_000),
      trialEndsAt: null,
      createdAt: new Date(now.getTime() - 86_400_000),
      price: { planCode: "BASIC", interval: "MONTH" as const, amountMinor: price.amountMinor, currency: "INR", razorpayPlanId: price.razorpayPlanId, approved: true, effectiveFrom: new Date(now.getTime() - 86_400_000), effectiveUntil: null },
      successfulPayments: [] as Array<{ amountMinor: number; currency: string; providerCreatedAt: Date | null; providerPaymentId: string | null }>,
    },
  };
  const repository = {
    listCurrentPlans: async () => ({
      currentPlanCode: "BUSINESS",
      hasBillingCustomer: true,
      plans: [
        { code: "BASIC", name: "Basic", description: null, supportTier: null, sortOrder: 1, trialDurationDays: null, salesAssisted: false, procurement: null, currentPlanCode: "BUSINESS", features: {}, limits: { maxVendors: 25, maxSuperAdmins: 1, maxEmployees: 3, storageMb: null }, prices: [price] },
        { code: "BUSINESS", name: "Business", description: null, supportTier: null, sortOrder: 2, trialDurationDays: null, salesAssisted: false, procurement: null, currentPlanCode: "BUSINESS", features: {}, limits: { maxVendors: 1000, maxSuperAdmins: 2, maxEmployees: 10, storageMb: 51200 }, prices: [] },
      ],
    }),
    getSubscription: async () => current,
    getEntitlementEvidence: async () => evidence,
  };
  const env: NodeJS.ProcessEnv = { BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify(policy) };
  const service = new CustomerBillingService(repository as never, env);
  const unpaid = await service.getSubscription("organization-a", { limit: 20, offset: 0 });
  assert.equal(unpaid?.subscription?.status, "ACTIVE", "provider lifecycle state remains separately observable");
  assert.equal(unpaid?.subscription?.providerStatus, "active");
  assert.equal(unpaid?.subscription?.paidAccessActive, false);
  assert.equal(unpaid?.subscription?.paidAccessStatus, "PAYMENT_FAILED");

  evidence.subscription.successfulPayments.push({ amountMinor: price.amountMinor, currency: "INR", providerCreatedAt: now, providerPaymentId: "pay_verified_a" });
  current.subscription.paymentStatus = "SUCCEEDED";
  const paid = await service.getSubscription("organization-a", { limit: 20, offset: 0 });
  assert.equal(paid?.subscription?.paidAccessActive, true);
  assert.equal(paid?.subscription?.paidAccessStatus, "PAID_ACCESS_ACTIVE");
  const plans = await service.listPlans("organization-a");
  assert.equal(plans.currentPlanCode, "BASIC");
  assert.equal(plans.currentPlanInterval, "MONTH");
  assert.equal(plans.plans.find((plan) => plan.code === "BASIC")?.current, true);
  assert.equal(plans.plans.find((plan) => plan.code === "BUSINESS")?.current, false);
});
