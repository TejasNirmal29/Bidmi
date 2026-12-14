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

test("active paid tier downgrades are blocked and never propose resource deletion", () => {
  const result = planChangePreview({ ...base, usage: { ...base.usage, vendors: 3 } });
  assert.equal(result.allowed, false);
  assert.equal(result.requestAvailable, false);
  assert.equal(result.direction, "DOWNGRADE");
  assert.ok(result.requestBlockers.some((blocker) => blocker.includes("upgrade-only")));
  assert.match(result.resourceHandling, /No resources will be removed/);
});

test("plan preview remains available independently of finance review but blocks a missing provider price", () => {
  const result = planChangePreview({ ...base, priceAvailable: false });
  assert.equal(result.allowed, false);
  assert.ok(result.blockers.some((blocker) => blocker.includes("approved current price")));
  assert.equal(result.requestAvailable, false);
});

test("an active buyer can request a higher tier and a Monthly-to-Annual change", () => {
  const result = planChangePreview({
    ...base,
    currentPlanCode: "BASIC",
    targetPlanCode: "BUSINESS",
    targetFeatures: { rfq: true, budget: true, analytics: true },
    targetLimits: { maxVendors: null, maxEmployees: null, maxSuperAdmins: 3, storageMb: null },
    usage: { ...base.usage, vendors: 3 },
  });
  assert.equal(result.allowed, true);
  assert.equal(result.requestAvailable, true);
  assert.deepEqual(result.requestBlockers, []);

  const annual = planChangePreview({
    ...base,
    currentPlanCode: "BASIC",
    currentInterval: "MONTH",
    targetPlanCode: "BASIC",
    targetInterval: "YEAR",
    usage: { ...base.usage, vendors: 3 },
  });
  assert.equal(annual.direction, "ANNUAL_COMMITMENT_UPGRADE");
  assert.equal(annual.requestAvailable, true);
});

test("down-tier and Annual-to-Monthly changes are blocked while upgrades remain available", () => {
  const downgrade = planChangePreview(base);
  const upgrade = planChangePreview({
    ...base,
    currentPlanCode: "BASIC",
    targetPlanCode: "BUSINESS",
    targetFeatures: { rfq: true, budget: true, analytics: true },
    targetLimits: { maxVendors: null, maxEmployees: null, maxSuperAdmins: 3, storageMb: null },
  });
  assert.equal(downgrade.requestAvailable, false);
  assert.ok(downgrade.blockers.includes("current usage exceeds one or more target plan quotas"));
  assert.equal(upgrade.allowed, true);

  const annualToMonthly = planChangePreview({
    ...base,
    currentPlanCode: "BUSINESS",
    currentInterval: "YEAR",
    targetPlanCode: "BUSINESS",
    targetInterval: "MONTH",
  });
  assert.equal(annualToMonthly.direction, "DOWNGRADE");
  assert.equal(annualToMonthly.requestAvailable, false);
});

test("a plan request is not offered without a provider price or active subscription", () => {
  const noPrice = planChangePreview({ ...base, priceAvailable: false });
  const notActive = planChangePreview({ ...base, subscriptionStatus: "PAST_DUE" });
  assert.equal(noPrice.requestAvailable, false);
  assert.equal(notActive.requestAvailable, false);
});
