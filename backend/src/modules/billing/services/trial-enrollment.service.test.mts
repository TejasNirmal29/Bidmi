import assert from "node:assert/strict";
import { test } from "node:test";
import { BASIC_FREE_TRIAL_CATALOG } from "../domain/basic-free-trial.mts";
import { TrialEnrollmentError, TrialEnrollmentService } from "./trial-enrollment.service.mts";

test("trial enrollment uses the built-in Basic terms without Razorpay or commercial approvals", async () => {
  const calls: unknown[] = [];
  const repository = { enrollTrial: async (input: unknown) => { calls.push(input); return { subscriptionId: "sub-test", trialEndsAt: new Date("2026-11-30T00:00:00Z"), replayed: false }; } };
  const input = { organizationId: "org-test", actorUserId: "buyer-admin", planCode: "BASIC", interval: "MONTH" as const, idempotencyKey: "trial-12345678" };
  const result = await new TrialEnrollmentService(repository).enroll(input);
  assert.equal(result.subscriptionId, "sub-test");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { ...input, catalog: {
    code: BASIC_FREE_TRIAL_CATALOG.code,
    version: BASIC_FREE_TRIAL_CATALOG.version,
    policyVersion: BASIC_FREE_TRIAL_CATALOG.policyVersion,
    trialDecisionRef: BASIC_FREE_TRIAL_CATALOG.trialDecisionRef,
    entitlementDecisionRef: BASIC_FREE_TRIAL_CATALOG.entitlementDecisionRef,
    catalogDecisionRef: BASIC_FREE_TRIAL_CATALOG.catalogDecisionRef,
    decouplingDecisionRef: BASIC_FREE_TRIAL_CATALOG.decouplingDecisionRef,
    durationDays: 30,
    perOrganizationLimit: 1,
  } });
});

test("trial enrollment rejects non-Basic plans, annual terms, invalid identity, and missing platform reason", async () => {
  const repository = { enrollTrial: async () => { throw new Error("must not be called"); } };
  const service = new TrialEnrollmentService(repository);
  const input = { organizationId: "org-test", actorUserId: "buyer-admin", planCode: "BASIC", interval: "MONTH" as const, idempotencyKey: "trial-12345678" };
  await assert.rejects(() => service.enroll({ ...input, planCode: "BUSINESS" }), (error: any) => error instanceof TrialEnrollmentError && error.statusCode === 400);
  await assert.rejects(() => service.enroll({ ...input, interval: "YEAR" }), (error: any) => error instanceof TrialEnrollmentError && error.statusCode === 400);
  await assert.rejects(() => service.enroll({ ...input, idempotencyKey: "short" }), /idempotency key/);
  await assert.rejects(() => service.enroll({ ...input, actorType: "PLATFORM" }), /recorded reason/);
});
