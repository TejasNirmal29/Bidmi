export type RazorpayLifecycleOperation = "PLAN_CREATE" | "SUBSCRIPTION_CREATE" | "AUTHORIZATION_ATTEMPT" | "CAPTURED_COLLECTION" | "CANCELLATION";

export const RAZORPAY_LIFECYCLE_EXPERIMENT_LIMITS = Object.freeze({
  plans: 2,
  subscriptions: 2,
  authorizations: 2,
  capturedCollections: 2,
  cancellations: 2,
  maximumSimulatedDebitMinor: 31_000,
  maximumSimulatedRefundOrCreditMinor: 31_000,
  sourcePlanMinor: 10_000,
  destinationPlanMinor: 20_000,
  maximumAuthorizationMinor: 500,
});

export interface RazorpayLifecycleExperimentCounters {
  planCreates: number;
  subscriptionCreates: number;
  authorizationAttempts: number;
  capturedCollections: number;
  cancellations: number;
  reservedOrObservedDebitMinor: number;
  observedRefundOrCreditMinor: number;
}

/**
 * Process-local experiment guard. This is defense in depth only: Razorpay does
 * not enforce its counters or aggregate ceilings. External execution requires a
 * separate dedicated approval and account-side monitoring. Ambiguous requests
 * stay charged against the counter and must never be retried.
 */
export class RazorpayLifecycleExperimentGuard {
  private readonly reservedCollections: number[] = [];
  private observedCollections = 0;
  private readonly counters: RazorpayLifecycleExperimentCounters = {
    planCreates: 0,
    subscriptionCreates: 0,
    authorizationAttempts: 0,
    capturedCollections: 0,
    cancellations: 0,
    reservedOrObservedDebitMinor: 0,
    observedRefundOrCreditMinor: 0,
  };

  constructor(private readonly enabled = false) {}

  snapshot(): Readonly<RazorpayLifecycleExperimentCounters> {
    return Object.freeze({ ...this.counters });
  }

  reserve(operation: RazorpayLifecycleOperation, amountMinor = 0): void {
    if (!this.enabled) throw new Error("RAZORPAY_LIFECYCLE_EXPERIMENT_DISABLED");
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) throw new TypeError("Experiment amount must be non-negative integer paise");
    const nextDebit = this.counters.reservedOrObservedDebitMinor + amountMinor;
    if (nextDebit > RAZORPAY_LIFECYCLE_EXPERIMENT_LIMITS.maximumSimulatedDebitMinor) throw new Error("EXPERIMENT_SIMULATED_DEBIT_CEILING_EXCEEDED");
    if (operation === "PLAN_CREATE" && this.counters.planCreates >= RAZORPAY_LIFECYCLE_EXPERIMENT_LIMITS.plans) throw new Error("EXPERIMENT_PLAN_CREATE_LIMIT_EXCEEDED");
    if (operation === "SUBSCRIPTION_CREATE" && this.counters.subscriptionCreates >= RAZORPAY_LIFECYCLE_EXPERIMENT_LIMITS.subscriptions) throw new Error("EXPERIMENT_SUBSCRIPTION_CREATE_LIMIT_EXCEEDED");
    if (operation === "AUTHORIZATION_ATTEMPT" && (this.counters.authorizationAttempts >= RAZORPAY_LIFECYCLE_EXPERIMENT_LIMITS.authorizations || amountMinor > RAZORPAY_LIFECYCLE_EXPERIMENT_LIMITS.maximumAuthorizationMinor)) throw new Error("EXPERIMENT_AUTHORIZATION_LIMIT_EXCEEDED");
    if (operation === "CAPTURED_COLLECTION") {
      if (this.counters.capturedCollections >= RAZORPAY_LIFECYCLE_EXPERIMENT_LIMITS.capturedCollections) throw new Error("EXPERIMENT_COLLECTION_LIMIT_EXCEEDED");
      const maximum = this.counters.capturedCollections === 0 ? RAZORPAY_LIFECYCLE_EXPERIMENT_LIMITS.sourcePlanMinor : RAZORPAY_LIFECYCLE_EXPERIMENT_LIMITS.destinationPlanMinor;
      if (amountMinor < 1 || amountMinor > maximum) throw new Error("EXPERIMENT_UNEXPECTED_COLLECTION_AMOUNT");
    }
    if (operation === "CANCELLATION" && this.counters.cancellations >= RAZORPAY_LIFECYCLE_EXPERIMENT_LIMITS.cancellations) throw new Error("EXPERIMENT_CANCELLATION_LIMIT_EXCEEDED");
    if (operation === "PLAN_CREATE") this.counters.planCreates += 1;
    if (operation === "SUBSCRIPTION_CREATE") this.counters.subscriptionCreates += 1;
    if (operation === "AUTHORIZATION_ATTEMPT") this.counters.authorizationAttempts += 1;
    if (operation === "CAPTURED_COLLECTION") {
      this.counters.capturedCollections += 1;
      this.reservedCollections.push(amountMinor);
    }
    if (operation === "CANCELLATION") this.counters.cancellations += 1;
    this.counters.reservedOrObservedDebitMinor = nextDebit;
  }

  observeCapturedCollection(amountMinor: number): void {
    if (!this.enabled) throw new Error("RAZORPAY_LIFECYCLE_EXPERIMENT_DISABLED");
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) throw new TypeError("Captured amount must be non-negative integer paise");
    const reserved = this.reservedCollections[this.observedCollections];
    if (reserved === undefined || amountMinor > reserved || (this.observedCollections === 0 && amountMinor !== RAZORPAY_LIFECYCLE_EXPERIMENT_LIMITS.sourcePlanMinor)) {
      throw new Error("EXPERIMENT_COLLECTION_DOES_NOT_MATCH_PRIOR_RESERVATION");
    }
    this.observedCollections += 1;
  }

  observeRefundOrCredit(amountMinor: number): void {
    if (!this.enabled) throw new Error("RAZORPAY_LIFECYCLE_EXPERIMENT_DISABLED");
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) throw new TypeError("Refund/credit amount must be non-negative integer paise");
    if (this.counters.observedRefundOrCreditMinor + amountMinor > RAZORPAY_LIFECYCLE_EXPERIMENT_LIMITS.maximumSimulatedRefundOrCreditMinor) throw new Error("EXPERIMENT_REFUND_OR_CREDIT_CEILING_EXCEEDED");
    this.counters.observedRefundOrCreditMinor += amountMinor;
  }
}

export function isRazorpayLifecycleExperimentEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== "production" && env.BILLING_MODE === "test" &&
    env.BILLING_RAZORPAY_LIFECYCLE_EXPERIMENT_ENABLED === "true" &&
    Boolean(env.BILLING_RAZORPAY_LIFECYCLE_EXPERIMENT_APPROVAL_REF?.trim());
}
