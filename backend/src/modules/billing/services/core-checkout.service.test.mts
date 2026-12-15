import assert from "node:assert/strict";
import test from "node:test";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { PENDING_COMMERCIAL_POLICY, type CommercialPolicy } from "../domain/commercial-policy.mts";
import { LOCAL_TEST_SANDBOX_AUTH_REF } from "../domain/test-sandbox-policy.mts";
import { CoreCheckoutError, CoreCheckoutRepositoryConflictError, CoreCheckoutService, type CoreCheckoutRepository } from "./core-checkout.service.mts";

const actor = { sub: "billing-admin-user", actorType: "BUYER" as const, organizationId: "org-from-auth", buyerPermission: "PROCUREMENT_ADMIN" };
const target = {
  planPriceId: "price-internal-id",
  razorpayPlanId: "plan_test_only",
  billingCustomerId: "billing-customer-internal-id",
  amountMinor: 12_500,
  currency: "INR",
};

function setup(options: { policy?: CommercialPolicy; approved?: boolean; entitlementBridgeEnabled?: boolean; manualTestCheckoutEnabled?: () => Promise<boolean>; taxInvoicePathReady?: boolean; resolveError?: Error; pendingError?: Error; providerError?: Error; attachError?: Error; expectedTotalCount?: number; target?: typeof target; localTestSandbox?: boolean; annualSandboxTestEnabled?: boolean } = {}) {
  const calls = { resolve: 0, createPending: 0, attach: 0, provider: 0 };
  const checkoutTarget = options.target ?? target;
  const repo: CoreCheckoutRepository = {
    resolveCheckoutTarget: async (input) => {
      calls.resolve += 1;
      assert.equal(input.organizationId, actor.organizationId);
      if (options.resolveError) throw options.resolveError;
      return checkoutTarget;
    },
    createPendingSubscription: async (input) => {
      calls.createPending += 1;
      assert.equal(input.organizationId, actor.organizationId);
      assert.equal(input.actorUserId, actor.sub);
      assert.equal(input.planPriceId, checkoutTarget.planPriceId);
      assert.equal(input.billingCustomerId, checkoutTarget.billingCustomerId);
      assert.equal(input.localTestSandbox, Boolean(options.localTestSandbox));
      if (options.pendingError) throw options.pendingError;
      return { id: "internal-subscription-id", status: "PENDING_AUTHORIZATION", version: 1, replayed: false };
    },
    attachProviderSubscription: async (input) => {
      calls.attach += 1;
      if (options.attachError) throw options.attachError;
      assert.equal(input.organizationId, actor.organizationId);
      assert.equal(input.subscriptionId, "internal-subscription-id");
      assert.equal(input.providerSubscriptionId, "sub_test_authorization");
    },
  };
  const service = new CoreCheckoutService(
    repo,
    options.policy ?? APPROVED_TEST_COMMERCIAL_POLICY,
    "razorpay_test",
    options.approved ?? true,
    options.localTestSandbox ? LOCAL_TEST_SANDBOX_AUTH_REF : "phase3a-test-approval",
    "rzp_test_public_key",
    {
      createSubscription: async (input) => {
        calls.provider += 1;
        if (options.providerError) throw options.providerError;
        assert.equal(input.organizationId, actor.organizationId);
        assert.equal(input.razorpayPlanId, checkoutTarget.razorpayPlanId);
        assert.equal(input.totalCount, options.expectedTotalCount ?? 1200);
        return { operationId: "00000000-0000-4000-8000-000000000001", subscriptionId: "sub_test_authorization", status: "created", replayed: false };
      },
    },
    options.entitlementBridgeEnabled ?? true,
    options.manualTestCheckoutEnabled ?? (async () => true),
    options.taxInvoicePathReady ?? false,
    options.localTestSandbox ?? false,
    options.annualSandboxTestEnabled ?? false,
  );
  return { service, calls };
}

test("assigned-price conflict stops checkout before a pending subscription or Razorpay call", async () => {
  const { service, calls } = setup({ resolveError: new CoreCheckoutRepositoryConflictError("Authorize the platform-assigned Business Monthly price") });
  await assert.rejects(
    service.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "assigned-price-mismatch" }),
    (error: unknown) => error instanceof CoreCheckoutError && error.statusCode === 409 &&
      /platform-assigned Business Monthly/.test(error.message),
  );
  assert.deepEqual(calls, { resolve: 1, createPending: 0, attach: 0, provider: 0 });
});

test("checkout preserves a pending subscription after an ambiguous provider timeout", async () => {
  const { service, calls } = setup({ taxInvoicePathReady: true, providerError: new Error("NETWORK_OR_TIMEOUT") });
  await assert.rejects(service.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "ambiguous-timeout" }), /NETWORK_OR_TIMEOUT/);
  assert.deepEqual(calls, { resolve: 1, createPending: 1, attach: 0, provider: 1 });
});

test("checkout retains the pending local subscription when provider success cannot be attached", async () => {
  const { service, calls } = setup({ taxInvoicePathReady: true, attachError: new Error("DATABASE_ATTACH_FAILED") });
  await assert.rejects(service.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "attach-failed" }), /DATABASE_ATTACH_FAILED/);
  assert.deepEqual(calls, { resolve: 1, createPending: 1, attach: 1, provider: 1 });
});

function localSandboxCommercialPolicy(): CommercialPolicy {
  const policy = structuredClone(APPROVED_TEST_COMMERCIAL_POLICY);
  policy.prices = [
    ["BASIC", "MONTH", 2_949_882, "plan_UBrGlh4ZKG7pX5"], ["BASIC", "YEAR", 33_628_655, "plan_UBrGm1b9Xuk8Iw"],
    ["BUSINESS", "MONTH", 5_899_882, "plan_UBrGmKMWXgAgdY"], ["BUSINESS", "YEAR", 67_258_655, "plan_UBrGmcWTkILaOv"],
    ["ENTERPRISE", "MONTH", 11_799_882, "plan_UBrGmt3It1tDeM"], ["ENTERPRISE", "YEAR", 134_518_655, "plan_UBrGnAdgbQBMPv"],
  ].map(([planCode, interval, amountMinor, razorpayPlanId]) => ({ planCode: String(planCode), interval: interval as "MONTH" | "YEAR",
    amountMinor: Number(amountMinor), razorpayPlanId: String(razorpayPlanId), currency: "INR", approved: true,
    approvalRef: `LOCAL_TEST_SANDBOX_${planCode}_${interval}` }));
  policy.tax = { approved: false, decisionRef: null, pricingMode: null, placeOfSupplyRule: null, taxRateSource: null, complianceReference: null };
  policy.invoice = { approved: false, decisionRef: null, issuer: null, authoritativeDocument: null, numberingPolicy: null, complianceReference: null };
  policy.enterpriseSelfService = { approved: true, decisionRef: "LOCAL_TEST_SANDBOX_ENTERPRISE_CONTACT_SALES_ONLY", enabled: false };
  policy.entitlementActivation = { approved: true, decisionRef: "LOCAL_TEST_SANDBOX_ENTITLEMENT_ACTIVATION_ONLY", enabled: true };
  return policy;
}

test("a policy without a recurring cycle count blocks before persistence or provider mutation", async () => {
  const { service, calls } = setup({ policy: PENDING_COMMERCIAL_POLICY });
  await assert.rejects(
    service.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "checkout-1" }),
    (error: unknown) => error instanceof CoreCheckoutError && error.statusCode === 409,
  );
  assert.deepEqual(calls, { resolve: 1, createPending: 0, attach: 0, provider: 0 });
});

test("Core checkout stays blocked when an approved policy is missing the selected interval cycle count", async () => {
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    subscriptionTerm: { ...APPROVED_TEST_COMMERCIAL_POLICY.subscriptionTerm, cycleCounts: { MONTH: null, YEAR: 1 } },
  };
  const { service, calls } = setup({ policy, taxInvoicePathReady: true });
  await assert.rejects(
    service.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "checkout-no-term" }),
    (error: unknown) => error instanceof CoreCheckoutError && error.statusCode === 409,
  );
  assert.deepEqual(calls, { resolve: 1, createPending: 0, attach: 0, provider: 0 });
});

test("Core checkout uses the owner-approved yearly total_count", async () => {
  const yearlyPrice = { ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, interval: "YEAR" as const };
  const policy: CommercialPolicy = { ...APPROVED_TEST_COMMERCIAL_POLICY, prices: [...APPROVED_TEST_COMMERCIAL_POLICY.prices, yearlyPrice] };
  const { service, calls } = setup({ policy, expectedTotalCount: 100, taxInvoicePathReady: true });
  const result = await service.createCheckout({ actor, planCode: "TEST_ONLY", interval: "YEAR", idempotencyKey: "checkout-yearly" });
  assert.equal(result.status, "PENDING_AUTHORIZATION");
  assert.equal(calls.provider, 1);
});

test("a DB-backed yearly plan price uses the owner-approved yearly cycle count", async () => {
  const { service, calls } = setup({ taxInvoicePathReady: true, expectedTotalCount: 100 });
  const result = await service.createCheckout({ actor, planCode: "TEST_ONLY", interval: "YEAR", idempotencyKey: "checkout-db-backed-year" });
  assert.equal(result.status, "PENDING_AUTHORIZATION");
  assert.deepEqual(calls, { resolve: 1, createPending: 1, attach: 1, provider: 1 });
});

test("caller-supplied cycle counts are ignored in favor of the server policy", async () => {
  const { service, calls } = setup({ taxInvoicePathReady: true, expectedTotalCount: 1200 });
  const untrustedInput = { actor, planCode: "TEST_ONLY", interval: "MONTH" as const, idempotencyKey: "checkout-count-override", totalCount: 1 };
  const result = await service.createCheckout(untrustedInput);
  assert.equal(result.status, "PENDING_AUTHORIZATION");
  assert.equal(calls.provider, 1);
});

test("a new subscription after expiry requires a fresh authenticated Buyer checkout request", async () => {
  const { service, calls } = setup({ taxInvoicePathReady: true });
  const result = await service.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "buyer-authorized-after-expiry" });
  assert.equal(result.status, "PENDING_AUTHORIZATION");
  assert.equal(calls.createPending, 1);
  assert.equal(calls.provider, 1);
});

test("Core checkout requires an authenticated organization buyer with billing-admin permission", async () => {
  const { service, calls } = setup();
  await assert.rejects(
    service.createCheckout({ actor: { ...actor, buyerPermission: "PROCUREMENT_STAFF" }, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "checkout-1" }),
    (error: unknown) => error instanceof CoreCheckoutError && error.statusCode === 403,
  );
  await assert.rejects(
    service.createCheckout({ actor: { ...actor, organizationId: null }, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "checkout-2" }),
    (error: unknown) => error instanceof CoreCheckoutError && error.statusCode === 403,
  );
  assert.deepEqual(calls, { resolve: 0, createPending: 0, attach: 0, provider: 0 });
});

test("Enterprise direct checkout uses the fixed configured price without a separate self-service gate", async () => {
  const enterprisePrice = {
    ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!,
    planCode: "ENTERPRISE",
    amountMinor: 3_540_000,
    razorpayPlanId: "plan_enterprise_month",
  };
  const policy: CommercialPolicy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [...APPROVED_TEST_COMMERCIAL_POLICY.prices, enterprisePrice],
    enterpriseSelfService: { ...APPROVED_TEST_COMMERCIAL_POLICY.enterpriseSelfService, enabled: false },
  };
  const { service, calls } = setup({ policy, target: { ...target, amountMinor: enterprisePrice.amountMinor, razorpayPlanId: enterprisePrice.razorpayPlanId } });
  const result = await service.createCheckout({ actor, planCode: "ENTERPRISE", interval: "MONTH", idempotencyKey: "checkout-enterprise" });
  assert.equal(result.status, "PENDING_AUTHORIZATION");
  assert.deepEqual(calls, { resolve: 1, createPending: 1, attach: 1, provider: 1 });
});

test("Core checkout creates only pending Core authorization and returns minimum browser data", async () => {
  const { service, calls } = setup({ taxInvoicePathReady: true });
  const result = await service.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "checkout-1" });
  assert.deepEqual(result, {
    provider: "razorpay",
    operationId: "00000000-0000-4000-8000-000000000001",
    keyId: "rzp_test_public_key",
    subscriptionId: "sub_test_authorization",
    status: "PENDING_AUTHORIZATION",
    replayed: false,
  });
  assert.deepEqual(calls, { resolve: 1, createPending: 1, attach: 1, provider: 1 });
  assert.equal("organizationId" in result, false);
  assert.equal("amountMinor" in result, false);
  assert.equal("razorpayPlanId" in result, false);
});

test("an existing current subscription becomes a clean 409 before any provider operation", async () => {
  const { service, calls } = setup({ taxInvoicePathReady: true, pendingError: new CoreCheckoutRepositoryConflictError("Organization already has a current core subscription") });
  await assert.rejects(
    service.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "checkout-current-trial" }),
    (error: unknown) => error instanceof CoreCheckoutError && error.statusCode === 409,
  );
  assert.deepEqual(calls, { resolve: 1, createPending: 1, attach: 0, provider: 0 });
});

test("Razorpay checkout does not depend on separate GST invoice readiness approval", async () => {
  const { service, calls } = setup();
  const result = await service.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "checkout-tax-independent" });
  assert.equal(result.status, "PENDING_AUTHORIZATION");
  assert.deepEqual(calls, { resolve: 1, createPending: 1, attach: 1, provider: 1 });
});

test("Razorpay checkout does not require a separate test-mode approval record", async () => {
  const { service, calls } = setup({ approved: false });
  const result = await service.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "checkout-no-approval-record" });
  assert.equal(result.status, "PENDING_AUTHORIZATION");
  assert.deepEqual(calls, { resolve: 1, createPending: 1, attach: 1, provider: 1 });
});

test("Core checkout does not require a separate entitlement bridge approval toggle", async () => {
  const { service, calls } = setup({ entitlementBridgeEnabled: false });
  const result = await service.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "checkout-no-bridge-toggle" });
  assert.equal(result.status, "PENDING_AUTHORIZATION");
  assert.deepEqual(calls, { resolve: 1, createPending: 1, attach: 1, provider: 1 });
});

test("explicit local Test Sandbox permits BASIC Monthly without Finance invoice approval and keeps other checkout scopes blocked", async () => {
  const policy = localSandboxCommercialPolicy();
  const checkoutTarget = { ...target, amountMinor: 2_949_882, razorpayPlanId: "plan_UBrGlh4ZKG7pX5" };
  const { service, calls } = setup({ policy, localTestSandbox: true, taxInvoicePathReady: false, target: checkoutTarget });
  const result = await service.createCheckout({ actor, planCode: "BASIC", interval: "MONTH", idempotencyKey: "sandbox-basic-month-01" });
  assert.equal(result.status, "PENDING_AUTHORIZATION");
  assert.equal(calls.provider, 1);

  for (const [planCode, interval] of [["BASIC", "YEAR"], ["ENTERPRISE", "MONTH"]] as const) {
    const blocked = setup({ policy, localTestSandbox: true, taxInvoicePathReady: false, target: checkoutTarget });
    await assert.rejects(blocked.service.createCheckout({ actor, planCode, interval, idempotencyKey: `sandbox-${planCode}-${interval}-01` }),
      (error: unknown) => error instanceof CoreCheckoutError && error.statusCode === 409);
    assert.equal(blocked.calls.provider, 0);
  }
});

test("local Test Sandbox rejects any policy carrying Finance or legal invoice approval data", async () => {
  const policy = localSandboxCommercialPolicy();
  policy.tax = { ...policy.tax, approved: true, decisionRef: "NOT_ALLOWED" };
  const { service, calls } = setup({ policy, localTestSandbox: true, target: { ...target, amountMinor: 2_949_882, razorpayPlanId: "plan_UBrGlh4ZKG7pX5" } });
  await assert.rejects(service.createCheckout({ actor, planCode: "BASIC", interval: "MONTH", idempotencyKey: "sandbox-invalid-finance-01" }),
    (error: unknown) => error instanceof CoreCheckoutError && error.statusCode === 409);
  assert.deepEqual(calls, { resolve: 0, createPending: 0, attach: 0, provider: 0 });
});

test("Core checkout does not require a separate Platform Admin enable toggle", async () => {
  const { service, calls } = setup({ manualTestCheckoutEnabled: async () => false });
  const result = await service.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "checkout-no-manual-toggle" });
  assert.equal(result.status, "PENDING_AUTHORIZATION");
  assert.deepEqual(calls, { resolve: 1, createPending: 1, attach: 1, provider: 1 });
});

test("Enterprise fixed-price checkout works in local Test Mode for monthly and configured annual prices", async () => {
  const policy = localSandboxCommercialPolicy();
  const monthly = setup({
    policy,
    localTestSandbox: true,
    expectedTotalCount: 1200,
    target: { ...target, amountMinor: 11_799_882, razorpayPlanId: "plan_UBrGmt3It1tDeM" },
  });
  const monthlyRes = await monthly.service.createCheckout({ actor, planCode: "ENTERPRISE", interval: "MONTH", idempotencyKey: "sandbox-ent-month-01" });
  assert.equal(monthlyRes.status, "PENDING_AUTHORIZATION");
  assert.equal(monthlyRes.subscriptionId, "sub_test_authorization");
  assert.equal(monthlyRes.keyId, "rzp_test_public_key");
  assert.equal(monthly.calls.provider, 1);

  const annual = setup({
    policy,
    localTestSandbox: true,
    annualSandboxTestEnabled: true,
    expectedTotalCount: 100,
    target: { ...target, amountMinor: 134_518_655, razorpayPlanId: "plan_UBrGnAdgbQBMPv" },
  });
  const annualRes = await annual.service.createCheckout({ actor, planCode: "ENTERPRISE", interval: "YEAR", idempotencyKey: "sandbox-ent-year-01" });
  assert.equal(annualRes.status, "PENDING_AUTHORIZATION");
  assert.equal(annual.calls.provider, 1);

  const nonSandbox = setup({
    policy: { ...APPROVED_TEST_COMMERCIAL_POLICY, enterpriseSelfService: { approved: true, decisionRef: "contact-sales-only", enabled: false } },
    localTestSandbox: false,
    taxInvoicePathReady: true,
    target: { ...target, amountMinor: 11_799_882, razorpayPlanId: "plan_UBrGmt3It1tDeM" },
  });
  const nonSandboxRes = await nonSandbox.service.createCheckout({ actor, planCode: "ENTERPRISE", interval: "MONTH", idempotencyKey: "non-sandbox-ent-enabled" });
  assert.equal(nonSandboxRes.status, "PENDING_AUTHORIZATION");
  assert.equal(nonSandbox.calls.provider, 1);
});

test("Basic Annual and Business Annual recurring plans work in local Test Mode only when annualSandboxTestEnabled is true", async () => {
  const policy = localSandboxCommercialPolicy();
  for (const [planCode, planId] of [["BASIC", "plan_UBrGm1b9Xuk8Iw"], ["BUSINESS", "plan_UBrGmcWTkILaOv"]] as const) {
    const enabled = new CoreCheckoutService(
      {
        resolveCheckoutTarget: async () => ({ billingCustomerId: "bc-1", planPriceId: `pp-${planCode}-year`, razorpayPlanId: planId, currency: "INR", amountMinor: planCode === "BASIC" ? 33_628_655 : 67_258_655 }),
        createPendingSubscription: async () => ({ id: `sub-local-${planCode}`, status: "PENDING_AUTHORIZATION", version: 1, replayed: false }),
        attachProviderSubscription: async () => {},
      },
      policy,
      "razorpay_test",
      true,
      "LOCAL_TEST_SANDBOX_OWNER_AUTHORIZATION_ONLY",
      "rzp_test_public_key",
      {
        createSubscription: async (input) => {
          assert.equal(input.razorpayPlanId, planId);
          assert.equal(input.totalCount, 100);
          return { operationId: `op-${planCode}`, subscriptionId: `sub_test_${planCode}_year`, status: "created", replayed: false };
        },
        requireSubscriptionAttachmentReconciliation: async () => {},
      },
      true,
      async () => true,
      false,
      true,
      true,
    );
    const res = await enabled.createCheckout({ actor, planCode, interval: "YEAR", idempotencyKey: `sandbox-${planCode}-year-01` });
    assert.equal(res.status, "PENDING_AUTHORIZATION");
    assert.equal(res.subscriptionId, `sub_test_${planCode}_year`);
  }
});

test("CoreCheckoutService enforces external Test Mode exposure guard fail-closed before provider mutation", async () => {
  const repo: CoreCheckoutRepository = {
    resolveCheckoutTarget: async () => target,
    createPendingSubscription: async () => ({ id: "sub-ext-1", status: "PENDING_AUTHORIZATION", version: 1, replayed: false }),
    attachProviderSubscription: async () => {},
  };

  // Fail closed when externalTestExperimentEnabled=true but no guard is supplied
  let providerCalls = 0;
  const noGuard = new CoreCheckoutService(
    repo,
    APPROVED_TEST_COMMERCIAL_POLICY,
    "razorpay_test",
    true,
    "phase3a-test-approval",
    "rzp_test_public_key",
    {
      createSubscription: async () => {
        providerCalls += 1;
        return { operationId: "op-1", subscriptionId: "sub_test", status: "created", replayed: false };
      },
    },
    true,
    async () => true,
    true,
    false,
    false,
    true,
    undefined,
  );
  await assert.rejects(
    noGuard.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "ext-no-guard" }),
    (err: unknown) => err instanceof CoreCheckoutError && err.statusCode === 503,
  );
  assert.equal(providerCalls, 0);

  // Guard rejects (e.g. expired manifest / unauthorized org / limit exceeded) -> provider never called
  const rejectingGuard = {
    reserveSourceSubscription: async () => {
      throw Object.assign(new Error("EXPERIMENT_MAX_EXPOSURE_EXCEEDED"), { statusCode: 409 });
    },
  };
  const blocked = new CoreCheckoutService(
    repo,
    APPROVED_TEST_COMMERCIAL_POLICY,
    "razorpay_test",
    true,
    "phase3a-test-approval",
    "rzp_test_public_key",
    {
      createSubscription: async () => {
        providerCalls += 1;
        return { operationId: "op-2", subscriptionId: "sub_test", status: "created", replayed: false };
      },
    },
    true,
    async () => true,
    true,
    false,
    false,
    true,
    rejectingGuard,
  );
  await assert.rejects(
    blocked.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "ext-blocked" }),
    (err: unknown) => err instanceof CoreCheckoutError && err.statusCode === 409 && /EXPERIMENT_MAX_EXPOSURE_EXCEEDED/.test(err.message),
  );
  assert.equal(providerCalls, 0);

  // Guard approves and receives exact amountMinor + idempotencyKey before provider call
  const reserved: Array<{ organizationId: string; razorpayPlanId: string; amountMinor: number; idempotencyKey: string }> = [];
  const allowed = new CoreCheckoutService(
    repo,
    APPROVED_TEST_COMMERCIAL_POLICY,
    "razorpay_test",
    true,
    "phase3a-test-approval",
    "rzp_test_public_key",
    {
      createSubscription: async () => {
        assert.equal(reserved.length, 1, "exposure must be reserved BEFORE provider.createSubscription");
        providerCalls += 1;
        return { operationId: "op-3", subscriptionId: "sub_test_ext", status: "created", replayed: false };
      },
    },
    true,
    async () => true,
    true,
    false,
    false,
    true,
    {
      reserveSourceSubscription: async (input) => {
        reserved.push(input);
      },
    },
  );
  const ok = await allowed.createCheckout({ actor, planCode: "TEST_ONLY", interval: "MONTH", idempotencyKey: "ext-ok-1" });
  assert.equal(ok.subscriptionId, "sub_test_ext");
  assert.equal(providerCalls, 1);
  assert.deepEqual(reserved[0], {
    organizationId: actor.organizationId,
    razorpayPlanId: target.razorpayPlanId,
    amountMinor: target.amountMinor,
    idempotencyKey: "ext-ok-1",
  });
});
