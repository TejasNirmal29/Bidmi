import test from "node:test";
import assert from "node:assert/strict";
import { assertDirectPlanAssignment, resolvePlatformAccessUntil } from "./plan-assignment-policy.mts";

const activePublicPlan = { isActive: true, isInternal: false, publicationStatus: "PUBLIC" } as const;

test("platform admin can directly assign an active published plan when billing is clear", () => {
  assert.doesNotThrow(() => assertDirectPlanAssignment(activePublicPlan, {
    activeSubscription: false,
    pendingProviderOperation: false,
  }));
});

test("direct assignment rejects missing, internal, inactive, and unpublished plans", () => {
  for (const plan of [
    null,
    { ...activePublicPlan, isInternal: true },
    { ...activePublicPlan, isActive: false },
    { ...activePublicPlan, publicationStatus: "DRAFT" },
  ]) {
    assert.throws(() => assertDirectPlanAssignment(plan, {
      activeSubscription: false,
      pendingProviderOperation: false,
    }));
  }
});

test("direct assignment fails closed for active subscriptions and unresolved provider operations", () => {
  assert.throws(() => assertDirectPlanAssignment(activePublicPlan, {
    activeSubscription: true,
    pendingProviderOperation: false,
  }), /Complete cancellation or reconciliation/);
  assert.throws(() => assertDirectPlanAssignment(activePublicPlan, {
    activeSubscription: false,
    pendingProviderOperation: true,
  }), /Complete cancellation or reconciliation/);
});

test("a paid Razorpay assignment has no automatic trial or manual access grant", () => {
  const accessUntil = resolvePlatformAccessUntil({
    price: { amountMinor: 24_999_00, razorpayPlanId: "plan_basic_monthly" },
    now: new Date("2026-12-13T00:00:00.000Z"),
  });
  assert.equal(accessUntil, null);
  assert.throws(() => resolvePlatformAccessUntil({
    price: { amountMinor: 24_999_00, razorpayPlanId: "plan_basic_monthly" },
    requestedDate: "2027-01-31",
  }), /cannot receive a manual access end date/);
});

test("a zero-price manual assignment retains its finite platform access grant", () => {
  const accessUntil = resolvePlatformAccessUntil({
    price: { amountMinor: 0, razorpayPlanId: null },
    requestedDate: "2027-01-31",
    now: new Date("2026-12-13T00:00:00.000Z"),
  });
  assert.equal(accessUntil?.toISOString(), "2027-01-31T18:29:59.999Z");
});
