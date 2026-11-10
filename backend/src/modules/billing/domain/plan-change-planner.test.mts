import assert from "node:assert/strict";
import test from "node:test";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "./commercial-policy.fixture.mts";
import { PENDING_COMMERCIAL_POLICY } from "./commercial-policy.mts";
import { planChangePreview } from "./plan-change-planner.mts";

const base = {
  currentPlanCode: "BUSINESS", currentInterval: "MONTH" as const,
  targetPlanCode: "BASIC", targetInterval: "MONTH" as const,
  currentFeatures: { rfq: true, budget: true }, targetFeatures: { rfq: true, budget: false },
  targetLimits: { maxVendors: 5, maxEmployees: 10, maxSuperAdmins: 1, storageMb: 100 },
  usage: { vendors: 8, employees: 4, superAdmins: 1, storageUsedMb: 22 },
  priceAvailable: true, subscriptionStatus: "ACTIVE",
};

test("plan preview lists over-quota usage and never proposes deletion", () => {
  const result = planChangePreview({ ...base, policy: APPROVED_TEST_COMMERCIAL_POLICY });
  assert.equal(result.allowed, false);
  assert.equal(result.direction, "DOWNGRADE_OR_MIXED");
  assert.deepEqual(result.overQuota, [{ resource: "vendors", used: 8, targetLimit: 5 }]);
  assert.match(result.resourceHandling, /No resources will be removed/);
});

test("plan preview fails closed when policy or current approved price is missing", () => {
  const result = planChangePreview({ ...base, priceAvailable: false, policy: PENDING_COMMERCIAL_POLICY });
  assert.equal(result.allowed, false);
  assert.ok(result.blockers.some((blocker) => blocker.includes("plan-change approval")));
  assert.ok(result.blockers.some((blocker) => blocker.includes("approved current price")));
});

test("a customer can request review for an approved destination without treating policy preview as provider approval", () => {
  const result = planChangePreview({ ...base, policy: PENDING_COMMERCIAL_POLICY });
  assert.equal(result.allowed, false, "provider execution remains blocked without plan-change approval");
  assert.equal(result.requestAvailable, true, "a non-chargeable request can be lodged for review");
  assert.ok(result.blockers.some((blocker) => blocker.includes("plan-change approval")));
});

test("review requests remain available while automatic plan changes are explicitly deferred", () => {
  const deferredPolicy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    planChanges: { ...APPROVED_TEST_COMMERCIAL_POLICY.planChanges, enabled: false, effectiveTiming: null, prorationTreatment: null },
  };
  const result = planChangePreview({ ...base, policy: deferredPolicy });
  assert.equal(result.requestAvailable, true);
  assert.ok(result.blockers.every((blocker) => !blocker.includes("plan-change policy")));
  assert.ok(result.blockers.includes("current usage exceeds one or more target plan quotas"));
});

test("a plan request is not offered without an approved target price or active subscription", () => {
  const noPrice = planChangePreview({ ...base, priceAvailable: false, policy: APPROVED_TEST_COMMERCIAL_POLICY });
  const notActive = planChangePreview({ ...base, subscriptionStatus: "PAST_DUE", policy: APPROVED_TEST_COMMERCIAL_POLICY });
  assert.equal(noPrice.requestAvailable, false);
  assert.equal(notActive.requestAvailable, false);
});
