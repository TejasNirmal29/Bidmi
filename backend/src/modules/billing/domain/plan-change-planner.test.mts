import assert from "node:assert/strict";
import test from "node:test";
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
  const result = planChangePreview(base);
  assert.equal(result.allowed, false);
  assert.equal(result.direction, "DOWNGRADE_OR_MIXED");
  assert.deepEqual(result.overQuota, [{ resource: "vendors", used: 8, targetLimit: 5 }]);
  assert.match(result.resourceHandling, /No resources will be removed/);
});

test("plan preview remains available independently of finance review but blocks a missing provider price", () => {
  const result = planChangePreview({ ...base, priceAvailable: false });
  assert.equal(result.allowed, false);
  assert.ok(result.blockers.some((blocker) => blocker.includes("approved current price")));
  assert.equal(result.requestAvailable, false);
});

test("an active buyer can schedule a provider-backed change without an admin review gate", () => {
  const result = planChangePreview({ ...base, usage: { ...base.usage, vendors: 3 } });
  assert.equal(result.allowed, true);
  assert.equal(result.requestAvailable, true);
  assert.deepEqual(result.requestBlockers, []);
});

test("over-quota use remains visible and blocks a downgrade without preventing upgrades", () => {
  const downgrade = planChangePreview(base);
  const upgrade = planChangePreview({
    ...base,
    currentPlanCode: "BASIC",
    targetPlanCode: "BUSINESS",
    targetFeatures: { rfq: true, budget: true, analytics: true },
    targetLimits: { maxVendors: null, maxEmployees: null, maxSuperAdmins: 3, storageMb: null },
  });
  assert.equal(downgrade.requestAvailable, true);
  assert.ok(downgrade.blockers.includes("current usage exceeds one or more target plan quotas"));
  assert.equal(upgrade.allowed, true);
});

test("a plan request is not offered without a provider price or active subscription", () => {
  const noPrice = planChangePreview({ ...base, priceAvailable: false });
  const notActive = planChangePreview({ ...base, subscriptionStatus: "PAST_DUE" });
  assert.equal(noPrice.requestAvailable, false);
  assert.equal(notActive.requestAvailable, false);
});
