import assert from "node:assert/strict";
import test from "node:test";
import { decideExistingPlanChangeOperation, isPlanChangeWithdrawalUncertain } from "./plan-change-authorization-state.mts";

test("authorization reuses only an unexpired untouched operation and never replaces uncertain state", () => {
  const active = { status: "AUTHORIZATION_PENDING", authorizationUnexpired: true, paymentId: null, mutationDispatchedAt: null, hasActiveLease: false };
  assert.deepEqual(decideExistingPlanChangeOperation(active), { kind: "REUSE_AUTHORIZATION" });
  for (const patch of [
    { authorizationUnexpired: false },
    { status: "RECONCILIATION_REQUIRED" },
    { status: "FAILED" },
    { status: "WITHDRAWN" },
    { paymentId: "pay_fixture" },
    { mutationDispatchedAt: new Date("2026-01-01T00:00:00Z") },
    { hasActiveLease: true },
  ]) {
    assert.equal(decideExistingPlanChangeOperation({ ...active, ...patch } as typeof active)?.kind, "BLOCK_UNCERTAIN");
  }
  assert.equal(decideExistingPlanChangeOperation(null), null);
});

test("withdrawal preserves uncertain operations, including dispatch intent and live leases", () => {
  assert.equal(isPlanChangeWithdrawalUncertain({ status: "AUTHORIZATION_PENDING", paymentId: null, mutationDispatchedAt: null, hasActiveLease: false }), false);
  for (const patch of [
    { status: "RECONCILIATION_REQUIRED" },
    { paymentId: "pay_fixture" },
    { mutationDispatchedAt: new Date("2026-01-01T00:00:00Z") },
    { hasActiveLease: true },
  ]) {
    assert.equal(isPlanChangeWithdrawalUncertain({ status: "AUTHORIZATION_PENDING", paymentId: null, mutationDispatchedAt: null, hasActiveLease: false, ...patch }), true);
  }
});
