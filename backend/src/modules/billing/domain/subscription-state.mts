import { commercialPolicyBlockers, financeTaxInvoicePolicyBlockers, type CommercialPolicy } from "./commercial-policy.mts";

export const BILLING_SUBSCRIPTION_STATUSES = [
  "TRIALING",
  "PENDING_AUTHORIZATION",
  "ACTIVE",
  "PAST_DUE",
  "SCHEDULED_CANCELLATION",
  "CANCELED",
  "EXPIRED",
] as const;

export type BillingSubscriptionStatus = (typeof BILLING_SUBSCRIPTION_STATUSES)[number];
export type SubscriptionTransitionSource =
  | "PROVIDER_WEBHOOK"
  | "PROVIDER_RECONCILIATION"
  | "APPROVED_TRIAL_POLICY"
  | "CUSTOMER_REQUEST"
  | "PLATFORM_ADMIN"
  | "PLATFORM_ADMIN_OVERRIDE"
  | "SYSTEM_EXPIRY";

export interface SubscriptionTransitionContext {
  source: SubscriptionTransitionSource;
  /** Set only after server-side verification of provider payment/authorization. */
  providerAuthorizationVerified?: boolean;
  /** Set only when a persisted payment fetch verified a renewal recovery. */
  renewalPaymentVerified?: boolean;
  /** Set only by the isolated Test Sandbox synchronizer after a verified signed webhook or strict authenticated provider reconciliation. */
  testSandboxPaymentVerified?: boolean;
  /** A policy object loaded by a trusted service; booleans from request input are not accepted. */
  commercialPolicy?: CommercialPolicy;
}

export interface SubscriptionTransition {
  from: BillingSubscriptionStatus;
  to: BillingSubscriptionStatus;
  version: number;
  changed: boolean;
}

const ALLOWED_TRANSITIONS: Record<BillingSubscriptionStatus, readonly BillingSubscriptionStatus[]> = {
  TRIALING: ["PENDING_AUTHORIZATION", "ACTIVE", "CANCELED", "EXPIRED"],
  // Razorpay can exhaust authentication/payment retries before the subscription
  // is ever active. Treat that as past due while keeping paid entitlement off.
  PENDING_AUTHORIZATION: ["ACTIVE", "PAST_DUE", "SCHEDULED_CANCELLATION", "CANCELED", "EXPIRED"],
  ACTIVE: ["PAST_DUE", "SCHEDULED_CANCELLATION", "CANCELED", "EXPIRED"],
  PAST_DUE: ["ACTIVE", "SCHEDULED_CANCELLATION", "CANCELED", "EXPIRED"],
  SCHEDULED_CANCELLATION: ["ACTIVE", "CANCELED", "EXPIRED"],
  CANCELED: [],
  EXPIRED: [],
};

export class InvalidSubscriptionTransitionError extends Error {
  constructor(from: BillingSubscriptionStatus, to: BillingSubscriptionStatus) {
    super(`Subscription transition ${from} -> ${to} is not allowed`);
    this.name = "InvalidSubscriptionTransitionError";
  }
}

export class BillingApprovalRequiredError extends Error {
  constructor(message = "Billing commercial policy requires approval") {
    super(message);
    this.name = "BillingApprovalRequiredError";
  }
}

export function canTransitionSubscription(
  from: BillingSubscriptionStatus,
  to: BillingSubscriptionStatus,
): boolean {
  return from === to || ALLOWED_TRANSITIONS[from].includes(to);
}

export function transitionSubscription(
  from: BillingSubscriptionStatus,
  to: BillingSubscriptionStatus,
  currentVersion: number,
  context: SubscriptionTransitionContext,
): SubscriptionTransition {
  if (!Number.isSafeInteger(currentVersion) || currentVersion < 1) {
    throw new RangeError("Subscription version must be a positive safe integer");
  }

  // Provider retries are naturally idempotent when the target state is already set.
  if (from === to) return { from, to, version: currentVersion, changed: false };
  if (!canTransitionSubscription(from, to)) throw new InvalidSubscriptionTransitionError(from, to);

  if (to === "ACTIVE") {
    if (from === "PAST_DUE") {
      if (!context.renewalPaymentVerified) throw new BillingApprovalRequiredError("Verified renewal payment is required to recover from past due");
      if (!context.commercialPolicy?.renewal.approved || !context.commercialPolicy.renewal.decisionRef) {
        throw new BillingApprovalRequiredError("Approved renewal policy is required to recover from past due");
      }
      if (financeTaxInvoicePolicyBlockers(context.commercialPolicy).length > 0) {
        throw new BillingApprovalRequiredError("Approved Finance tax and invoice policy is required to recover paid access");
      }
      return { from, to, version: currentVersion + 1, changed: true };
    }
    if (!context.providerAuthorizationVerified) {
      throw new BillingApprovalRequiredError("Verified provider authorization is required before activation");
    }
    if (!context.commercialPolicy || (!context.testSandboxPaymentVerified && commercialPolicyBlockers(context.commercialPolicy).length > 0)) {
      throw new BillingApprovalRequiredError("Complete approved commercial policy is required before activation");
    }
    if (from === "TRIALING" && context.commercialPolicy.trial.enabled !== true) {
      throw new BillingApprovalRequiredError("Approved trial conversion policy is required before activation");
    }
  }

  return { from, to, version: currentVersion + 1, changed: true };
}

export function allowedSubscriptionTransitions(
  from: BillingSubscriptionStatus,
): readonly BillingSubscriptionStatus[] {
  return ALLOWED_TRANSITIONS[from];
}
