import assert from "node:assert/strict";
import { test } from "node:test";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { TrialEnrollmentError, TrialEnrollmentService } from "./trial-enrollment.service.mts";

function approvedPolicy() {
  return {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [{ ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode: "BASIC", interval: "MONTH" as const, amountMinor: 199_900, currency: "INR", razorpayPlanId: "plan_test_basic", approved: true, approvalRef: "COMM-PRICE-1" }],
    trial: { approved: true, decisionRef: "COMM-TRIAL-1", policyVersion: "basic-30-day-v1", enabled: true, durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND" as const },
    entitlementActivation: { approved: true, decisionRef: "BILLING-ACTIVATION-1", enabled: true },
    trialCatalog: { approved: true, decisionRef: "CATALOG-1", enabled: true, code: "BASIC_FREE_TRIAL", version: 1, planCode: "BASIC" as const, decoupledFromPaidPricing: true, decouplingDecisionRef: "DECOUPLING-1" },
  };
}

test("trial enrollment needs independent catalog, approved trial terms, and the enabled entitlement bridge", async () => {
  const calls: unknown[] = [];
  const repository = { enrollTrial: async (input: unknown) => { calls.push(input); return { subscriptionId: "sub-test", trialEndsAt: new Date("2026-11-30T00:00:00Z"), replayed: false }; } };
  const input = { organizationId: "org-test", actorUserId: "buyer-admin", planCode: "BASIC", interval: "MONTH" as const, idempotencyKey: "trial-12345678" };
  await assert.rejects(() => new TrialEnrollmentService(repository, approvedPolicy(), false).enroll(input), TrialEnrollmentError);
  await assert.rejects(() => new TrialEnrollmentService(repository, { ...approvedPolicy(), trial: { ...approvedPolicy().trial, paymentMethodRequired: true } }, true).enroll(input), TrialEnrollmentError);
  const result = await new TrialEnrollmentService(repository, approvedPolicy(), true, true).enroll(input);
  assert.equal(result.subscriptionId, "sub-test");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { ...input, catalog: { code: "BASIC_FREE_TRIAL", version: 1, policyVersion: "basic-30-day-v1", trialDecisionRef: "COMM-TRIAL-1", entitlementDecisionRef: "BILLING-ACTIVATION-1", catalogDecisionRef: "CATALOG-1", decouplingDecisionRef: "DECOUPLING-1", durationDays: 30, perOrganizationLimit: 1 } });
});

test("trial enrollment rejects missing catalog approval and invalid request identity", async () => {
  const repository = { enrollTrial: async () => { throw new Error("must not be called"); } };
  const input = { organizationId: "org-test", actorUserId: "buyer-admin", planCode: "BASIC", interval: "MONTH" as const, idempotencyKey: "trial-12345678" };
  await assert.rejects(() => new TrialEnrollmentService(repository, { ...approvedPolicy(), trialCatalog: { ...approvedPolicy().trialCatalog, approved: false } }, true, true).enroll(input), /approved BASIC trial catalog/);
  await assert.rejects(() => new TrialEnrollmentService(repository, approvedPolicy(), true).enroll({ ...input, idempotencyKey: "short" }), /idempotency key/);
});
