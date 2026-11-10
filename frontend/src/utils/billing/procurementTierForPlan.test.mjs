import assert from "node:assert/strict";
import test from "node:test";
import { getPlannedProcurementTier } from "./procurementTierForPlan.js";

test("fixed Core plan identities map to the documented bundled Procurement tiers", () => {
  assert.equal(getPlannedProcurementTier("TRIAL"), "TRIAL");
  assert.equal(getPlannedProcurementTier("BASIC"), "SILVER");
  assert.equal(getPlannedProcurementTier("BUSINESS"), "GOLD");
  assert.equal(getPlannedProcurementTier("ENTERPRISE"), "DIAMOND");
});

test("unknown plan identities do not imply a Procurement tier", () => {
  assert.equal(getPlannedProcurementTier("CUSTOM"), null);
  assert.equal(getPlannedProcurementTier(null), null);
});
