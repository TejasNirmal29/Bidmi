import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { EntitlementActivationBlockedError } from "./entitlement-activation-bridge.service.mts";
import type { CheckoutVerificationTarget } from "./checkout-verification.service.mts";
import { CheckoutVerificationError, CheckoutVerificationService, RazorpayApiPaymentReconciliationService } from "./checkout-verification.service.mts";
import { PENDING_COMMERCIAL_POLICY } from "../domain/commercial-policy.mts";

const target: CheckoutVerificationTarget = {
  id: "internal-subscription",
  organizationId: "organization-a",
  providerSubscriptionId: "sub_test123",
  currentPlanId: "legacy-plan",
  razorpayPlanId: "plan_test123",
  status: "PENDING_AUTHORIZATION",
  amountMinor: 100,
  currency: "INR",
};
const payment = { id: "pay_test123", status: "captured", amount: 100, currency: "INR", subscription_id: "sub_test123", createdAt: new Date("2026-01-01T00:00:00.000Z") };
const secret = "test-key-secret";
const signature = createHmac("sha256", secret).update("pay_test123|sub_test123").digest("hex");

function setup(options: {
  owner?: CheckoutVerificationTarget | null;
  payment?: Omit<typeof payment, "subscription_id"> & { subscription_id?: string };
  subscriptionStatus?: string;
  paidCount?: number;
  totalCount?: number;
  activator?: { activate(input: any): Promise<any> };
  persistVerifiedEvidence?: boolean;
  applyError?: Error;
} = {}) {
  const calls = { providerSubscription: 0, providerPayment: 0, apply: 0, organizationId: "" };
  const service = new CheckoutVerificationService(
    {
      findTarget: async (organizationId, subscriptionId) => {
        calls.organizationId = organizationId;
        return organizationId === "organization-a" && subscriptionId === "sub_test123" ? options.owner ?? target : null;
      },
      applyVerified: async (input) => {
        calls.apply += 1;
        if (options.applyError) throw options.applyError;
        assert.equal(input.target.organizationId, "organization-a");
        assert.equal(input.actorUserId, "buyer-admin");
        return { status: "ACTIVE", paymentStatus: "SUCCEEDED", replayed: calls.apply > 1, paymentTransactionId: "payment-transaction-a" };
      },
    },
    {
      fetchSubscription: async (subscriptionId) => {
        calls.providerSubscription += 1;
        return {
          subscriptionId,
          status: options.subscriptionStatus ?? "active",
          planId: "plan_test123",
          currentPeriodStart: new Date("2026-01-01T00:00:00.000Z"),
          currentPeriodEnd: new Date("2027-01-01T00:00:00.000Z"),
          ...(options.paidCount == null ? {} : { paidCount: options.paidCount }),
          ...(options.totalCount == null ? {} : { totalCount: options.totalCount }),
        };
      },
      fetchPayment: async () => {
        calls.providerPayment += 1;
        return options.payment ?? payment;
      },
    },
    secret,
    APPROVED_TEST_COMMERCIAL_POLICY,
    options.activator ?? { activate: async () => ({ previousPlanId: "legacy-plan", newPlanId: "paid-plan", replayed: false }) },
    false,
    options.persistVerifiedEvidence ?? true,
  );
  return { service, calls };
}

const input = { organizationId: "organization-a", actorUserId: "buyer-admin", paymentId: payment.id, subscriptionId: "sub_test123", signature };

test("checkout callback verifies signature and provider ownership before persistence", async () => {
  const { service, calls } = setup();
  const result = await service.verify(input);
  assert.deepEqual(result, { status: "ACTIVE", paymentStatus: "SUCCEEDED", replayed: false, entitlementActivation: { status: "ACTIVATED", replayed: false } });
  assert.deepEqual(calls, { providerSubscription: 1, providerPayment: 1, apply: 1, organizationId: "organization-a" });
});

test("repeated captured checkout verification rechecks provider evidence and replays the same persisted transaction", async () => {
  const { service, calls } = setup({ owner: { ...target, status: "ACTIVE" } });
  const first = await service.verify(input);
  const second = await service.verify(input);
  assert.equal(first.paymentStatus, "SUCCEEDED");
  assert.equal(second.paymentStatus, "SUCCEEDED");
  assert.equal(second.replayed, true);
  assert.equal(calls.providerPayment, 2);
  assert.equal(calls.providerSubscription, 2);
  assert.equal(calls.apply, 2);
});

test("the six approved plan intervals verify captured payments and never promote failed attempts", async () => {
  const entries = [
    ["BASIC", "MONTH", 1_180_000, "plan_basic_month"], ["BASIC", "YEAR", 14_160_000, "plan_basic_year"],
    ["BUSINESS", "MONTH", 2_360_000, "plan_business_month"], ["BUSINESS", "YEAR", 28_320_000, "plan_business_year"],
    ["ENTERPRISE", "MONTH", 3_540_000, "plan_enterprise_month"], ["ENTERPRISE", "YEAR", 42_480_000, "plan_enterprise_year"],
  ] as const;
  const fixedNow = new Date("2026-11-19T00:00:00.000Z");
  for (const [planCode, interval, amountMinor, razorpayPlanId] of entries) {
    for (const providerStatus of ["captured", "failed"] as const) {
      const paymentId = `pay_${planCode.toLowerCase()}_${interval.toLowerCase()}_${providerStatus}`;
      const providerSubscriptionId = `sub_${planCode.toLowerCase()}_${interval.toLowerCase()}`;
      const start = new Date("2026-01-01T00:00:00.000Z");
      const end = new Date(interval === "YEAR" ? "2027-01-01T00:00:00.000Z" : "2026-12-01T00:00:00.000Z");
      const sig = createHmac("sha256", secret).update(`${paymentId}|${providerSubscriptionId}`).digest("hex");
      let writes = 0;
      const service = new CheckoutVerificationService({
        findTarget: async () => ({ ...target, id: `${planCode}-${interval}`, providerSubscriptionId, razorpayPlanId, amountMinor, planCode, interval, status: "PENDING_AUTHORIZATION" }),
        applyVerified: async ({ payment: paid }) => {
          writes += 1;
          return { status: "ACTIVE", paymentStatus: paid.status === "captured" ? "SUCCEEDED" : "FAILED", replayed: writes > 1, paymentTransactionId: `${paymentId}-local` };
        },
      }, {
        fetchSubscription: async () => ({ subscriptionId: providerSubscriptionId, status: "active", planId: razorpayPlanId, currentPeriodStart: start, currentPeriodEnd: end }),
        fetchPayment: async () => ({ id: paymentId, status: providerStatus, amount: amountMinor, currency: "INR", subscription_id: providerSubscriptionId, createdAt: new Date("2026-01-02T00:00:00.000Z") }),
      }, secret, APPROVED_TEST_COMMERCIAL_POLICY, { activate: async () => ({ previousPlanId: "legacy", newPlanId: planCode, replayed: false }) }, false, true, () => fixedNow);
      const result = await service.verify({ organizationId: "organization-a", actorUserId: "buyer-admin", paymentId, subscriptionId: providerSubscriptionId, signature: sig });
      assert.equal(result.paymentStatus, providerStatus === "captured" ? "SUCCEEDED" : "FAILED", `${planCode} ${interval} ${providerStatus}`);
      assert.equal(writes, 1);
    }
  }
});

test("completed annual subscription keeps a verified 1-of-1 captured current period active but never succeeds on a failed payment", async () => {
  const paid = setup({ owner: { ...target, status: "PENDING_AUTHORIZATION", interval: "YEAR" }, subscriptionStatus: "completed", paidCount: 1, totalCount: 1 });
  const paidResult = await paid.service.verify(input);
  assert.equal(paidResult.status, "ACTIVE");
  assert.equal(paidResult.paymentStatus, "SUCCEEDED");

  const failed = setup({ owner: { ...target, status: "PENDING_AUTHORIZATION", interval: "YEAR" }, subscriptionStatus: "completed", paidCount: 1, totalCount: 1, payment: { ...payment, status: "failed" } });
  const failedResult = await failed.service.verify(input);
  assert.equal(failedResult.paymentStatus, "FAILED");
  assert.notEqual(failedResult.paymentStatus, "SUCCEEDED");
});

test("verified checkout invokes the entitlement bridge with tenant, plan, payment and approval evidence", async () => {
  let activationInput: Record<string, unknown> | undefined;
  const { service } = setup({ activator: { activate: async (input) => {
    activationInput = input;
    return { previousPlanId: "legacy-plan", newPlanId: "business-plan", replayed: false };
  } } });
  const result = await service.verify(input);
  assert.equal(result.entitlementActivation?.status, "ACTIVATED");
  assert.equal(activationInput?.organizationId, "organization-a");
  assert.equal(activationInput?.subscriptionId, "internal-subscription");
  assert.equal(activationInput?.paymentTransactionId, "payment-transaction-a");
  assert.equal(activationInput?.expectedCurrentPlanId, "legacy-plan");
  assert.equal(activationInput?.approvalRef, "test-fixture-only");
});

test("verified payment remains recorded with an explicit activation blocker when the bridge is disabled", async () => {
  const { service } = setup({ activator: { activate: async () => { throw new EntitlementActivationBlockedError(["BILLING_ENTITLEMENT_BRIDGE_ENABLED is not true"]); } } });
  const result = await service.verify(input);
  assert.equal(result.status, "ACTIVE");
  assert.equal(result.paymentStatus, "PENDING");
  assert.deepEqual(result.entitlementActivation, { status: "BLOCKED", blockers: ["BILLING_ENTITLEMENT_BRIDGE_ENABLED is not true"] });
});

test("sandbox browser callback verifies provider evidence but waits for the signed webhook before persisting payment or activating", async () => {
  const { service, calls } = setup({ persistVerifiedEvidence: false, activator: { activate: async () => { throw new Error("must not activate from browser callback"); } } });
  const result = await service.verify(input);
  assert.deepEqual(result, { status: "PENDING_AUTHORIZATION", paymentStatus: "PENDING", replayed: false, entitlementActivation: { status: "PENDING_WEBHOOK" } });
  assert.deepEqual(calls, { providerSubscription: 1, providerPayment: 1, apply: 0, organizationId: "organization-a" });
});

test("accepts signed checkout pair when payment fetch omits subscription_id", async () => {
  const { service, calls } = setup({ payment: { id: payment.id, status: "captured", amount: payment.amount, currency: payment.currency, createdAt: payment.createdAt }, persistVerifiedEvidence: false });
  const result = await service.verify(input);
  assert.equal(result.entitlementActivation?.status, "PENDING_WEBHOOK");
  assert.equal(calls.apply, 0);
});

test("a foreign organization cannot resolve another tenant's pending provider subscription", async () => {
  const { service, calls } = setup();
  await assert.rejects(service.verify({ ...input, organizationId: "organization-b" }),
    (error: unknown) => error instanceof CheckoutVerificationError && error.statusCode === 404);
  assert.equal(calls.providerSubscription, 0);
  assert.equal(calls.providerPayment, 0);
  assert.equal(calls.apply, 0);
});

test("bad signatures and mismatched payment identity/price never persist", async () => {
  const wrongSignature = setup();
  await assert.rejects(wrongSignature.service.verify({ ...input, signature: "a".repeat(64) }),
    (error: unknown) => error instanceof CheckoutVerificationError && error.statusCode === 400);
  assert.equal(wrongSignature.calls.providerPayment, 0);

  for (const alteredPayment of [
    { ...payment, subscription_id: "sub_other" },
    { ...payment, amount: 101 },
    { ...payment, currency: "USD" },
    { ...payment, status: "unrecognized" },
  ]) {
    const mismatch = setup({ payment: alteredPayment });
    await assert.rejects(mismatch.service.verify(input), CheckoutVerificationError);
    assert.equal(mismatch.calls.apply, 0);
  }

  const wrongProviderPlan = setup({ owner: { ...target, razorpayPlanId: "plan_wrong_app" } });
  await assert.rejects(wrongProviderPlan.service.verify(input),
    (error: unknown) => error instanceof CheckoutVerificationError && error.statusCode === 409);
  assert.equal(wrongProviderPlan.calls.apply, 0);
});

test("unsupported authoritative subscription state does not write", async () => {
  const { service, calls } = setup({ subscriptionStatus: "unexpected" });
  await assert.rejects(service.verify(input),
    (error: unknown) => error instanceof CheckoutVerificationError && error.statusCode === 409);
  assert.equal(calls.apply, 0);
});

test("operator API reconciliation requires linked captured invoice/payment, exact customer and current period, then persists once", async () => {
  const now = Date.now();
  const createdAt = new Date(now - 5_000);
  const paidAt = new Date(now - 3_000);
  const reconciliationTarget: CheckoutVerificationTarget = {
    ...target, status: "PENDING_AUTHORIZATION", amountMinor: 2_949_882, currency: "INR",
    razorpayPlanId: "plan_UBrGlh4ZKG7pX5", providerCustomerId: "cus_tenant_a",
    providerCreationVerified: true, planCode: "BASIC", interval: "MONTH",
  };
  const sandboxPolicy = {
    ...PENDING_COMMERCIAL_POLICY,
    checkoutEnabled: true,
    prices: ([
      ["BASIC", "MONTH", 2_949_882, "plan_UBrGlh4ZKG7pX5"], ["BASIC", "YEAR", 33_628_655, "plan_UBrGm1b9Xuk8Iw"],
      ["BUSINESS", "MONTH", 5_899_882, "plan_UBrGmKMWXgAgdY"], ["BUSINESS", "YEAR", 67_258_655, "plan_UBrGmcWTkILaOv"],
      ["ENTERPRISE", "MONTH", 11_799_882, "plan_UBrGmt3It1tDeM"], ["ENTERPRISE", "YEAR", 134_518_655, "plan_UBrGnAdgbQBMPv"],
    ] as const).map(([planCode, interval, amountMinor, razorpayPlanId]) => ({ planCode, interval, amountMinor, razorpayPlanId, currency: "INR", approved: true, approvalRef: `LOCAL_TEST_SANDBOX_${planCode}_${interval}` })),
    subscriptionTerm: { ...PENDING_COMMERCIAL_POLICY.subscriptionTerm, cycleCounts: { MONTH: 1200, YEAR: 100 } },
    enterpriseSelfService: { approved: true, decisionRef: "LOCAL_TEST_SANDBOX_ENTERPRISE_CONTACT_SALES_ONLY", enabled: false },
    entitlementActivation: { approved: true, decisionRef: "LOCAL_TEST_SANDBOX_ENTITLEMENT_ACTIVATION_ONLY", enabled: true },
  };
  let applies = 0;
  const repository = {
    findTarget: async () => reconciliationTarget,
    applyVerified: async (value: any) => {
      applies += 1;
      assert.equal(value.evidenceSource, "RAZORPAY_API_RECONCILIATION");
      assert.equal(value.invoice.id, "inv_linked");
      assert.equal(value.invoice.paymentId, "pay_captured");
      return { status: "ACTIVE" as const, paymentStatus: "SUCCEEDED" as const, replayed: applies > 1, paymentTransactionId: "payment-row" };
    },
  };
  const invoice = { id: "inv_linked", subscriptionId: "sub_test123", status: "paid", paymentId: "pay_captured", amount: 2_949_882, amountPaid: 2_949_882, currency: "INR", paidAt };
  const provider = {
    fetchSubscription: async () => ({ subscriptionId: "sub_test123", status: "active", planId: "plan_UBrGlh4ZKG7pX5", providerCustomerId: "cus_tenant_a", currentPeriodStart: new Date(now - 10_000), currentPeriodEnd: new Date(now + 30 * 86_400_000) }),
    fetchPayment: async () => ({ id: "pay_captured", status: "captured", amount: 2_949_882, currency: "INR", subscription_id: "sub_test123", createdAt }),
    fetchSubscriptionInvoices: async () => [invoice],
  };
  const service = new RazorpayApiPaymentReconciliationService(repository as any, provider, sandboxPolicy, true);
  const reconciliationInput = { organizationId: "organization-a", actorUserId: "buyer-admin", subscriptionId: "sub_test123", paymentId: "pay_captured" };
  assert.equal((await service.reconcile(reconciliationInput)).paymentStatus, "SUCCEEDED");
  assert.equal((await service.reconcile(reconciliationInput)).replayed, true);
  assert.equal(applies, 2); // Persistence layer owns uniqueness/idempotency.

  const wrongTenantProvider = { ...provider, fetchSubscription: async () => ({ ...await provider.fetchSubscription(), providerCustomerId: "cus_other_tenant" }) };
  const mismatch = new RazorpayApiPaymentReconciliationService(repository as any, wrongTenantProvider, sandboxPolicy, true);
  await assert.rejects(mismatch.reconcile(reconciliationInput), /customer/);
  const disabled = new RazorpayApiPaymentReconciliationService(repository as any, provider, sandboxPolicy, false);
  await assert.rejects(disabled.reconcile(reconciliationInput), /isolated Test Sandbox/);
});

test("active subscription cannot produce false payment success for uncaptured payment", async () => {
  const { service } = setup({
    owner: { ...target, status: "ACTIVE" },
    payment: { ...payment, status: "failed" },
  });
  const result = await service.verify(input);
  assert.equal(result.status, "ACTIVE");
  assert.equal(result.paymentStatus, "FAILED");
  assert.equal(result.entitlementActivation?.status, "NOT_ELIGIBLE");
});

test("active subscription verification does not swallow persistence failures", async () => {
  const { service } = setup({
    owner: { ...target, status: "ACTIVE" },
    applyError: new Error("Payment identifier is already attached to another billing record"),
  });
  await assert.rejects(service.verify(input), (error: any) => {
    return error instanceof CheckoutVerificationError && error.statusCode === 409 &&
      error.message.includes("attached to a different");
  });
});

test("checkout persistence failure returns retryable error and never success", async () => {
  const { service } = setup({ applyError: new Error("database unavailable") });
  await assert.rejects(service.verify(input), (error: unknown) =>
    error instanceof CheckoutVerificationError && error.statusCode === 503);
});
