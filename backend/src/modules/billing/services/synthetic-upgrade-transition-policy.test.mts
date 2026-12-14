import assert from "node:assert/strict";
import test from "node:test";
import {
  destinationPriceForCurrentPeriod,
  isSyntheticUpgradeTransitionAllowed,
  resolveUpgradeTaxTreatment,
} from "./synthetic-upgrade-vertical-slice.service.mts";

test("Monthly to Annual is an eligible same-tier paid commitment upgrade", () => {
  for (const planCode of ["BASIC", "BUSINESS", "ENTERPRISE"]) {
    assert.equal(isSyntheticUpgradeTransitionAllowed(planCode, planCode, "MONTH", "YEAR"), true);
  }
});

test("tier upgrades remain supported and self-service downgrades stay blocked", () => {
  assert.equal(isSyntheticUpgradeTransitionAllowed("BASIC", "BUSINESS", "MONTH", "MONTH"), true);
  assert.equal(isSyntheticUpgradeTransitionAllowed("BUSINESS", "ENTERPRISE", "MONTH", "YEAR"), true);
  assert.equal(isSyntheticUpgradeTransitionAllowed("BUSINESS", "BASIC", "MONTH", "MONTH"), false);
});

test("Annual to Monthly and same-interval same-tier changes are not upgrades", () => {
  assert.equal(isSyntheticUpgradeTransitionAllowed("BUSINESS", "BUSINESS", "YEAR", "MONTH"), false);
  assert.equal(isSyntheticUpgradeTransitionAllowed("BUSINESS", "BUSINESS", "MONTH", "MONTH"), false);
});

test("Basic to Business and Enterprise accept matching inclusive tax policies", () => {
  const basic = { pricingMode: "INCLUSIVE", taxRateBps: 1800 };
  for (const target of ["BUSINESS", "ENTERPRISE"]) {
    assert.equal(isSyntheticUpgradeTransitionAllowed("BASIC", target, "MONTH", "MONTH"), true);
    assert.equal(resolveUpgradeTaxTreatment(basic, { pricingMode: "INCLUSIVE", taxRateBps: 1800 }, false), "TAX_INCLUSIVE_18_GST");
  }
});

test("Upgrade tax policies reject mismatched rates and pricing modes", () => {
  const source = { pricingMode: "INCLUSIVE", taxRateBps: 1800 };
  assert.throws(() => resolveUpgradeTaxTreatment(source, { pricingMode: "INCLUSIVE", taxRateBps: 1200 }, false), /UPGRADE_TAX_PRICING_POLICY_MISMATCH/);
  assert.throws(() => resolveUpgradeTaxTreatment(source, { pricingMode: "EXCLUSIVE", taxRateBps: 1800 }, false), /UPGRADE_TAX_PRICING_POLICY_MISMATCH/);
});

test("Upgrade quotes reject missing or unsupported tax policy with an actionable unavailable code", () => {
  assert.throws(() => resolveUpgradeTaxTreatment(null, { pricingMode: "INCLUSIVE", taxRateBps: 1800 }, false, "BASIC", "BUSINESS", "MONTH"), /BASIC.*MONTH/);
  assert.throws(() => resolveUpgradeTaxTreatment({ pricingTreatment: "GST_EXCLUDED", approvalStatus: "PENDING" }, { pricingMode: "EXCLUSIVE", taxRateBps: 1800 }, false), /UPGRADE_TAX_PRICING_POLICY_UNAVAILABLE/);
});

test("Annual commitment checkout compares the annual rate's monthly equivalent during the current monthly term", () => {
  assert.equal(destinationPriceForCurrentPeriod(119_988, "MONTH", "YEAR"), 9_999);
  assert.throws(() => destinationPriceForCurrentPeriod(119_988, "YEAR", "MONTH"));
});
