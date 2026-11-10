import assert from "node:assert/strict";
import { test } from "node:test";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { assertPriceApprovalMatchesPolicy, assertProviderLinkAllowed } from "./plan-pricing.service.mts";

const price = APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!;

test("approval requires the exact approved plan, interval, amount, currency and reference", () => {
  assert.doesNotThrow(() => assertPriceApprovalMatchesPolicy({
    planCode: price.planCode, interval: price.interval, amountMinor: price.amountMinor, currency: price.currency,
  }, APPROVED_TEST_COMMERCIAL_POLICY, price.approvalRef ?? undefined));
  assert.throws(() => assertPriceApprovalMatchesPolicy({
    planCode: price.planCode, interval: price.interval, amountMinor: price.amountMinor + 1, currency: price.currency,
  }, APPROVED_TEST_COMMERCIAL_POLICY, price.approvalRef ?? undefined), /exactly match/);
  assert.throws(() => assertPriceApprovalMatchesPolicy({
    planCode: price.planCode, interval: "YEAR", amountMinor: price.amountMinor, currency: price.currency,
  }, APPROVED_TEST_COMMERCIAL_POLICY, price.approvalRef ?? undefined), /exactly match/);
  assert.throws(() => assertPriceApprovalMatchesPolicy({
    planCode: price.planCode, interval: price.interval, amountMinor: price.amountMinor, currency: "USD",
  }, APPROVED_TEST_COMMERCIAL_POLICY, price.approvalRef ?? undefined), /exactly match/);
  assert.throws(() => assertPriceApprovalMatchesPolicy({
    planCode: price.planCode, interval: price.interval, amountMinor: price.amountMinor, currency: price.currency,
  }, APPROVED_TEST_COMMERCIAL_POLICY, "invented-ref"), /exactly match/);
});

test("provider linking requires authorized Test Mode and exact candidate mapping", () => {
  const env = {
    BILLING_PROVIDER_MODE: "razorpay_test",
    BILLING_CONTROL_ENVIRONMENT: "isolated-test",
    BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED: "true",
    BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF: "owner-test-auth.md",
    RAZORPAY_KEY_ID: "rzp_test_synthetic",
    RAZORPAY_KEY_SECRET: "synthetic-secret",
    RAZORPAY_ACCOUNT_ID: "acct_synthetic",
  } as NodeJS.ProcessEnv;
  const input = { planCode: price.planCode, interval: price.interval, currency: price.currency, amountMinor: price.amountMinor, razorpayPlanId: price.razorpayPlanId! };
  assert.doesNotThrow(() => assertProviderLinkAllowed(env, APPROVED_TEST_COMMERCIAL_POLICY, input, "owner-test-auth.md"));
  assert.throws(() => assertProviderLinkAllowed({ ...env, BILLING_PROVIDER_MODE: "razorpay_live" }, APPROVED_TEST_COMMERCIAL_POLICY, input, "owner-test-auth.md"), /Test Mode/);
  assert.throws(() => assertProviderLinkAllowed({ ...env, RAZORPAY_KEY_ID: "rzp_live_synthetic" }, APPROVED_TEST_COMMERCIAL_POLICY, input, "owner-test-auth.md"), /Test Mode/);
  assert.throws(() => assertProviderLinkAllowed({ ...env, BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED: "false" }, APPROVED_TEST_COMMERCIAL_POLICY, input, "owner-test-auth.md"), /authorization reference/);
  assert.throws(() => assertProviderLinkAllowed(env, APPROVED_TEST_COMMERCIAL_POLICY, { ...input, amountMinor: input.amountMinor + 1 }, "owner-test-auth.md"), /must match/);
  assert.throws(() => assertProviderLinkAllowed(env, APPROVED_TEST_COMMERCIAL_POLICY, { ...input, interval: "YEAR" }, "owner-test-auth.md"), /must match/);
  assert.throws(() => assertProviderLinkAllowed(env, APPROVED_TEST_COMMERCIAL_POLICY, { ...input, currency: "USD" }, "owner-test-auth.md"), /must match/);
  assert.throws(() => assertProviderLinkAllowed(env, APPROVED_TEST_COMMERCIAL_POLICY, { ...input, razorpayPlanId: "plan_other" }, "owner-test-auth.md"), /must match/);
  assert.throws(() => assertProviderLinkAllowed(env, APPROVED_TEST_COMMERCIAL_POLICY, input, "different-ref"), /authorization reference/);
});
