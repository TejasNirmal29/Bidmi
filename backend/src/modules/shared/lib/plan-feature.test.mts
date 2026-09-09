/**
 * Pure helpers mirroring frontend hasPlanFeature fail-closed policy.
 * Kept in backend tests so CI validates entitlement semantics without a FE runner.
 */
import test from "node:test";
import assert from "node:assert/strict";

function hasPlanFeature(
  user: { features?: Record<string, boolean> | null } | null,
  key: string | undefined,
): boolean {
  if (!key) return true;
  const features = user?.features;
  if (!features || typeof features !== "object") return false;
  return features[key] === true;
}

test("hasPlanFeature fails closed when features missing", () => {
  assert.equal(hasPlanFeature(null, "rfq"), false);
  assert.equal(hasPlanFeature({}, "rfq"), false);
  assert.equal(hasPlanFeature({ features: null }, "rfq"), false);
});

test("hasPlanFeature requires explicit true", () => {
  assert.equal(hasPlanFeature({ features: { rfq: true } }, "rfq"), true);
  assert.equal(hasPlanFeature({ features: { rfq: false } }, "rfq"), false);
  assert.equal(hasPlanFeature({ features: {} }, "rfq"), false);
});

test("hasPlanFeature allows missing key only when key absent", () => {
  assert.equal(hasPlanFeature({ features: { rfq: true } }, undefined), true);
  assert.equal(hasPlanFeature({ features: { rfq: true } }, ""), true);
});
