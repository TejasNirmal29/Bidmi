export type CorePlanCode = "BASIC" | "BUSINESS" | "ENTERPRISE";
export type CoreProcurementTier = "TRIAL" | "SILVER" | "GOLD" | "DIAMOND";
export type EffectiveCoreSubscriptionStatus = "TRIALING" | "PENDING_AUTHORIZATION" | "ACTIVE" | "PAST_DUE" | "SCHEDULED_CANCELLATION" | "CANCELED" | "EXPIRED";

export interface VerifiedCoreEntitlement {
  planCode: CorePlanCode;
  status: EffectiveCoreSubscriptionStatus;
  periodEnd: Date | null;
  /** True only for server-persisted state established through verified provider/trial evidence. */
  activationVerified: boolean;
  /** Required for paid states; must represent a persisted succeeded payment for this effective period. */
  paymentVerified: boolean;
  trialPolicyApproved: boolean;
  now?: Date;
}

const PAID_PLAN_TIER: Record<CorePlanCode, Exclude<CoreProcurementTier, "TRIAL">> = {
  BASIC: "SILVER",
  BUSINESS: "GOLD",
  ENTERPRISE: "DIAMOND",
};

/**
 * Resolve the product-approved tier from trusted, effective Core subscription
 * evidence. This pure resolver does not persist or alter legacy entitlements.
 */
export function resolveCoreProcurementTier(input: VerifiedCoreEntitlement): CoreProcurementTier | null {
  const now = input.now ?? new Date();
  if (!input.periodEnd || !Number.isFinite(input.periodEnd.getTime()) || input.periodEnd <= now) return null;
  if (input.status === "TRIALING") return input.activationVerified && input.trialPolicyApproved ? "TRIAL" : null;
  if (input.status !== "ACTIVE" && input.status !== "SCHEDULED_CANCELLATION") return null;
  if (!input.activationVerified || !input.paymentVerified) return null;
  return PAID_PLAN_TIER[input.planCode] ?? null;
}
