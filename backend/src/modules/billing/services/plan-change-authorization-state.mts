/**
 * Legacy plan-change authorization must never replace an operation whose
 * provider outcome could still be payable or in flight. Only an unexpired,
 * untouched authorization may be replayed. A new operation is created only
 * when no prior operation exists for the request.
 */
export interface ExistingPlanChangeOperationState {
  status: string;
  authorizationUnexpired: boolean;
  paymentId: string | null;
  mutationDispatchedAt: Date | string | null;
  hasActiveLease: boolean;
}

export type ExistingPlanChangeOperationDecision =
  | { kind: "REUSE_AUTHORIZATION" }
  | { kind: "BLOCK_UNCERTAIN"; reason: string };

export function decideExistingPlanChangeOperation(
  operation: ExistingPlanChangeOperationState | null,
): ExistingPlanChangeOperationDecision | null {
  if (operation === null) return null;
  if (operation.status === "AUTHORIZATION_PENDING" && operation.authorizationUnexpired &&
      operation.paymentId === null && operation.mutationDispatchedAt === null && !operation.hasActiveLease) {
    return { kind: "REUSE_AUTHORIZATION" };
  }
  return {
    kind: "BLOCK_UNCERTAIN",
    reason: "A prior plan-change payment operation exists; refresh status or resolve it before requesting another authorization",
  };
}

export function isPlanChangeWithdrawalUncertain(input: {
  status: string;
  paymentId: string | null;
  mutationDispatchedAt: Date | string | null;
  hasActiveLease: boolean;
}): boolean {
  return input.paymentId !== null || input.mutationDispatchedAt !== null || input.hasActiveLease ||
    ["PAYMENT_VERIFIED", "PROVIDER_UPDATE_PENDING", "PROVIDER_CONFIRMED", "RECONCILIATION_REQUIRED"].includes(input.status);
}
