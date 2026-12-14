import assert from "node:assert/strict";
import test from "node:test";
import { PENDING_COMMERCIAL_POLICY, type CommercialPolicy } from "../domain/commercial-policy.mts";
import { RAZORPAY_PLAN_CANDIDATES } from "../domain/razorpay-plan-candidates.mts";
import { assertReadOnlyVerificationRuntime, validateReadOnlyPlanPolicy, verifySixPlansReadOnly } from "./razorpay-test-plan-verification.mts";

function policy(): CommercialPolicy {
  return {
    ...PENDING_COMMERCIAL_POLICY,
    prices: RAZORPAY_PLAN_CANDIDATES.map((plan) => ({
      planCode: plan.planCode, interval: plan.interval, currency: "INR", amountMinor: plan.grossAmountMinor,
      razorpayPlanId: plan.razorpayPlanId, approved: true, approvalRef: "synthetic-policy-fixture",
    })),
    subscriptionTerm: { approved: true, decisionRef: "docs/billing/BIDMI_SUBSCRIPTION_CYCLE_OWNER_APPROVAL_2026-11-08.md", cycleCounts: { MONTH: 1200, YEAR: 100 } },
    enterpriseSelfService: { approved: true, decisionRef: "synthetic-policy-fixture", enabled: false },
  };
}

test("read-only runtime accepts only test credentials with checkout, webhook, entitlements and Live Mode off", () => {
  const env = {
    BILLING_PROVIDER_MODE: "razorpay_test", BILLING_LIVE_MODE_AUTHORIZED: "false",
    BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "false", BILLING_RAZORPAY_WEBHOOK_ENABLED: "false",
    BILLING_ENTITLEMENT_BRIDGE_ENABLED: "false", RAZORPAY_KEY_ID: "rzp_test_synthetic",
    RAZORPAY_KEY_SECRET: "synthetic-secret-only", RAZORPAY_ACCOUNT_ID: "acc_synthetic",
    BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED: "true",
    BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF: "synthetic-authorization-fixture",
  } as NodeJS.ProcessEnv;
  assert.equal(assertReadOnlyVerificationRuntime(env), "acc_synthetic");
  for (const [key, value] of [["BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED", "true"], ["BILLING_RAZORPAY_WEBHOOK_ENABLED", "true"], ["BILLING_ENTITLEMENT_BRIDGE_ENABLED", "true"], ["BILLING_LIVE_MODE_AUTHORIZED", "true"], ["BILLING_PROVIDER_MODE", "razorpay_live"], ["RAZORPAY_KEY_ID", "rzp_live_synthetic"]]) {
    assert.throws(() => assertReadOnlyVerificationRuntime({ ...env, [key]: value } as NodeJS.ProcessEnv));
  }
});

test("policy validation binds six plan IDs, gross paise amounts, currency and approved cycle counts", () => {
  validateReadOnlyPlanPolicy(policy());
  const bad = policy();
  bad.subscriptionTerm = { ...bad.subscriptionTerm, cycleCounts: { MONTH: 11, YEAR: 1 } };
  assert.throws(() => validateReadOnlyPlanPolicy(bad), /cycle policy/);
});

test("mock provider verifies all six plans using read-only lookups only", async () => {
  const calls: string[] = [];
  const verified = await verifySixPlansReadOnly({
    async fetchPlan(planId) {
      calls.push(planId);
      const plan = RAZORPAY_PLAN_CANDIDATES.find((item) => item.razorpayPlanId === planId)!;
      return { id: planId, item: { amount: plan.grossAmountMinor, currency: "INR" }, period: plan.interval === "MONTH" ? "monthly" : "yearly", interval: 1 };
    },
  }, policy());
  assert.deepEqual(verified, RAZORPAY_PLAN_CANDIDATES.map((item) => item.key));
  assert.equal(calls.length, 6);
  assert.equal(new Set(calls).size, 6);
});

test("invalid local mapping or provider mismatch rejects before claiming full verification", async () => {
  const invalid = policy();
  invalid.prices[0]!.amountMinor += 1;
  let calls = 0;
  await assert.rejects(verifySixPlansReadOnly({ async fetchPlan() { calls += 1; return {}; } }, invalid));
  assert.equal(calls, 0);
  await assert.rejects(verifySixPlansReadOnly({ async fetchPlan(planId) {
    const plan = RAZORPAY_PLAN_CANDIDATES.find((item) => item.razorpayPlanId === planId)!;
    return { id: planId, item: { amount: plan.grossAmountMinor + 1, currency: "INR" }, period: plan.interval === "MONTH" ? "monthly" : "yearly", interval: 1 };
  } }, policy()), /does not match/);
});
