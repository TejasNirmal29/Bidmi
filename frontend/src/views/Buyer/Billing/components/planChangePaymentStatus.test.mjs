import assert from "node:assert/strict";
import test from "node:test";
import { getPlanChangePaymentUiState, shouldShowPlanChangeRecovery } from "./planChangePaymentStatus.mjs";

test("a disabled execution gate never exposes Buyer payment authorization", () => {
  assert.equal(getPlanChangePaymentUiState(null, false).canAuthorize, false);
  assert.equal(getPlanChangePaymentUiState({ status: "AUTHORIZATION_PENDING", expiresAt: new Date(Date.now() + 60_000) }, false).canAuthorize, false);
});

test("uncertain and reconciliation operation states require refresh and cannot authorize or withdraw", () => {
  for (const status of ["PAYMENT_PENDING", "PAYMENT_VERIFIED", "PROVIDER_UPDATE_PENDING", "PROVIDER_CONFIRMED", "ENTITLEMENT_ACTIVATED", "RECONCILIATION_REQUIRED"]) {
    const state = getPlanChangePaymentUiState({ status }, true);
    assert.equal(state.canAuthorize, false, status);
    assert.equal(state.canWithdraw, false, status);
    assert.equal(state.canRefresh, true, status);
  }
});

test("authorization is available only for an unexpired persisted authorization operation and enabled gate", () => {
  const operation = { status: "AUTHORIZATION_PENDING", authorizationAvailable: true };
  assert.equal(getPlanChangePaymentUiState(operation, true).canAuthorize, true);
  assert.equal(getPlanChangePaymentUiState({ ...operation, authorizationAvailable: false }, true).canAuthorize, false);
});

test("request recovery remains visible after it leaves the ordinary pending-request states", () => {
  assert.equal(shouldShowPlanChangeRecovery("RECONCILIATION_REQUIRED", null), true);
  assert.equal(shouldShowPlanChangeRecovery("REQUESTED", "PROVIDER_UPDATE_PENDING"), true);
  assert.equal(shouldShowPlanChangeRecovery("COMPLETED", "COMPLETED"), false);
  assert.equal(shouldShowPlanChangeRecovery("WITHDRAWN", null), false);
});

test("request-level payment pending without a correlated durable operation cannot start another authorization", () => {
  const state = getPlanChangePaymentUiState(null, true, "PAYMENT_PENDING");
  assert.equal(state.canAuthorize, false);
  assert.equal(state.canWithdraw, false);
  assert.equal(state.canRefresh, true);
});

test("cancelled or withdrawn payment operations cannot be replayed as a fresh Buyer authorization", () => {
  for (const status of ["CANCELED", "CANCELLED", "WITHDRAWN", "COMPLETED"]) {
    const state = getPlanChangePaymentUiState({ status }, true);
    assert.equal(state.canAuthorize, false, status);
    assert.equal(state.canRefresh, true, status);
  }
  assert.equal(shouldShowPlanChangeRecovery("APPROVED", "COMPLETED"), true);
});
