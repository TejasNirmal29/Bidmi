const PAYMENT_UNCERTAIN_STATES = new Set([
  "PAYMENT_PENDING",
  "PAYMENT_VERIFIED",
  "MUTATION_DISPATCHED",
  "PROVIDER_UPDATE_PENDING",
  "PROVIDER_CONFIRMED",
  "ENTITLEMENT_ACTIVATED",
  "RECONCILIATION_REQUIRED",
]);

const TERMINAL_OR_AMBIGUOUS_STATES = new Set(["FAILED", "EXPIRED", "CANCELED", "CANCELLED", "WITHDRAWN", "COMPLETED"]);
const RECOVERABLE_REQUEST_STATES = new Set([
  "PAYMENT_PENDING",
  "PROVIDER_UPDATE_PENDING",
  "PROVIDER_CONFIRMED",
  "RECONCILIATION_REQUIRED",
  "FAILED",
]);

export function getPlanChangePaymentUiState(paymentOperation, canAuthorize, requestStatus = null) {
  const status = paymentOperation?.status ?? null;
  if (requestStatus === "PAYMENT_PENDING" && status === null) {
    return { kind: "PROCESSING", canAuthorize: false, canWithdraw: false, canRefresh: true };
  }
  if (status === "RECONCILIATION_REQUIRED") {
    return { kind: "RECONCILIATION", canAuthorize: false, canWithdraw: false, canRefresh: true };
  }
  if (PAYMENT_UNCERTAIN_STATES.has(status)) {
    return { kind: "PROCESSING", canAuthorize: false, canWithdraw: false, canRefresh: true };
  }
  if (TERMINAL_OR_AMBIGUOUS_STATES.has(status)) {
    return { kind: "REVIEW", canAuthorize: false, canWithdraw: false, canRefresh: true };
  }
  if (status === "AUTHORIZATION_PENDING") {
    const unexpired = paymentOperation.authorizationAvailable === true;
    return {
      kind: unexpired ? "AUTHORIZATION" : "REVIEW",
      canAuthorize: Boolean(canAuthorize && unexpired),
      canWithdraw: unexpired,
      canRefresh: !unexpired,
    };
  }
  return {
    kind: "REQUEST",
    canAuthorize: Boolean(canAuthorize),
    canWithdraw: true,
    canRefresh: false,
  };
}

export function shouldShowPlanChangeRecovery(requestStatus, paymentOperationStatus) {
  if (["COMPLETED", "EXECUTED", "WITHDRAWN", "REJECTED", "CANCELLED"].includes(requestStatus)) return false;
  return RECOVERABLE_REQUEST_STATES.has(requestStatus) ||
    PAYMENT_UNCERTAIN_STATES.has(paymentOperationStatus) ||
    TERMINAL_OR_AMBIGUOUS_STATES.has(paymentOperationStatus);
}
