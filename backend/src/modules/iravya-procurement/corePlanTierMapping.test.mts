import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveCoreProcurementTier } from "./corePlanTierMapping.mts";

const periodEnd = new Date("2027-01-01T00:00:00.000Z");
const now = new Date("2026-01-01T00:00:00.000Z");

test("verified effective Core plans resolve to the approved bundled Procurement tiers", () => {
  for (const [planCode, expected] of [["BASIC", "UNIVERSAL"], ["BUSINESS", "UNIVERSAL"], ["ENTERPRISE", "UNIVERSAL"]] as const) {
    assert.equal(resolveCoreProcurementTier({ planCode, status: "ACTIVE", periodEnd, activationVerified: true, paymentVerified: true, trialPolicyApproved: false, now }), expected);
  }
});

test("trial tier requires effective trial state and approved trial policy", () => {
  const base = { planCode: "BASIC" as const, status: "TRIALING" as const, periodEnd, activationVerified: true, paymentVerified: false, now };
  assert.equal(resolveCoreProcurementTier({ ...base, trialPolicyApproved: true }), "TRIAL");
  assert.equal(resolveCoreProcurementTier({ ...base, trialPolicyApproved: false }), null);
});

test("pending, delinquent, canceled, expired, and elapsed Core access do not resolve a tier", () => {
  for (const status of ["PENDING_AUTHORIZATION", "PAST_DUE", "CANCELED", "EXPIRED"] as const) {
    assert.equal(resolveCoreProcurementTier({ planCode: "BUSINESS", status, periodEnd, activationVerified: true, paymentVerified: true, trialPolicyApproved: true, now }), null);
  }
  assert.equal(resolveCoreProcurementTier({ planCode: "BUSINESS", status: "ACTIVE", periodEnd: now, activationVerified: true, paymentVerified: true, trialPolicyApproved: false, now }), null);
});

test("paid tiers require verified activation and a succeeded payment for the effective period", () => {
  const base = { planCode: "BUSINESS" as const, status: "ACTIVE" as const, periodEnd, trialPolicyApproved: false, now };
  assert.equal(resolveCoreProcurementTier({ ...base, activationVerified: false, paymentVerified: true }), null);
  assert.equal(resolveCoreProcurementTier({ ...base, activationVerified: true, paymentVerified: false }), null);
});
