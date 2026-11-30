import {
  isRazorpayLifecycleExperimentEnabled,
  RazorpayLifecycleExperimentGuard,
} from "./razorpay-lifecycle-experiment-guard.mts";

export interface LifecycleExperimentSubscription {
  id: string;
  hostedCheckoutUrl: string;
  periodEnd: Date;
  startAt: Date | null;
}

export interface LifecycleExperimentPort {
  createPlan(input: { name: "BidMI Test Lifecycle Source" | "BidMI Test Lifecycle Destination"; amountMinor: 10_000 | 20_000 }): Promise<{ id: string }>;
  createSubscription(input: { planId: string; startAt: Date | null; totalCount: 1; operationRef: string }): Promise<LifecycleExperimentSubscription>;
  authorizeHostedSubscription(input: { subscriptionId: string; hostedCheckoutUrl: string; maximumAuthorizationMinor: 500 }): Promise<{ authorized: boolean; capturedAmountMinor: number; capturedPaymentVerified: boolean }>;
  cancelSubscription(input: { subscriptionId: string; atPeriodEnd: boolean }): Promise<{ cancellationConfirmed: boolean; renewalsPrevented: boolean }>;
}

export interface LifecycleExperimentResult {
  status: "COMPLETED" | "STOPPED" | "RECONCILIATION_REQUIRED";
  sourcePlanId: string | null;
  destinationPlanId: string | null;
  sourceSubscriptionId: string | null;
  destinationSubscriptionId: string | null;
  counters: ReturnType<RazorpayLifecycleExperimentGuard["snapshot"]>;
  reason?: string;
}

/**
 * Staged lifecycle experiment. The injected hosted-checkout interaction must
 * report server-verified captured payment evidence; this runner never trusts UI
 * success alone. It deliberately has no differential order/add-on step.
 */
export class RazorpayLifecycleExperimentRunner {
  private readonly guard: RazorpayLifecycleExperimentGuard;
  private readonly enabled: boolean;
  private readonly cancellationAttempts = new Set<string>();

  constructor(private readonly port: LifecycleExperimentPort, enabled = false) {
    this.enabled = enabled;
    this.guard = new RazorpayLifecycleExperimentGuard(enabled);
  }

  async run(input: { operationRef: string; approvalRef?: string; env?: NodeJS.ProcessEnv }): Promise<LifecycleExperimentResult> {
    if (!input.operationRef.trim()) throw new TypeError("A unique experiment operation reference is required");
    const env = input.env ?? process.env;
    if (!isRazorpayLifecycleExperimentEnabled(env) || !input.approvalRef?.trim() || !this.guardEnabled()) {
      return this.result("STOPPED", null, null, null, null, "Dedicated lifecycle experiment gate and approval reference are required");
    }

    let sourcePlanId: string | null = null;
    let destinationPlanId: string | null = null;
    let source: LifecycleExperimentSubscription | null = null;
    let destination: LifecycleExperimentSubscription | null = null;
    let failure: string | undefined;
    try {
      this.guard.reserve("PLAN_CREATE");
      sourcePlanId = (await this.port.createPlan({ name: "BidMI Test Lifecycle Source", amountMinor: 10_000 })).id;
      if (!/^plan_[A-Za-z0-9]+$/.test(sourcePlanId)) throw new Error("SOURCE_PLAN_RESPONSE_INVALID");
      this.guard.reserve("PLAN_CREATE");
      destinationPlanId = (await this.port.createPlan({ name: "BidMI Test Lifecycle Destination", amountMinor: 20_000 })).id;
      if (!/^plan_[A-Za-z0-9]+$/.test(destinationPlanId)) throw new Error("DESTINATION_PLAN_RESPONSE_INVALID");

      this.guard.reserve("SUBSCRIPTION_CREATE");
      source = await this.port.createSubscription({ planId: sourcePlanId, startAt: null, totalCount: 1, operationRef: input.operationRef });
      if (!/^sub_[A-Za-z0-9]+$/.test(source.id) || !source.hostedCheckoutUrl.startsWith("https://") || !Number.isFinite(source.periodEnd.getTime()) || source.periodEnd.getTime() <= Date.now()) throw new Error("SOURCE_SUBSCRIPTION_RESPONSE_INVALID");

      this.guard.reserve("AUTHORIZATION_ATTEMPT", 500);
      this.guard.reserve("CAPTURED_COLLECTION", 10_000);
      const sourceAuth = await this.port.authorizeHostedSubscription({ subscriptionId: source.id, hostedCheckoutUrl: source.hostedCheckoutUrl, maximumAuthorizationMinor: 500 });
      this.guard.observeCapturedCollection(sourceAuth.capturedAmountMinor);
      if (!sourceAuth.authorized || sourceAuth.capturedAmountMinor !== 10_000 || !sourceAuth.capturedPaymentVerified) throw new Error("SOURCE_AUTH_OR_CAPTURE_EVIDENCE_FAILED");

      this.guard.reserve("SUBSCRIPTION_CREATE");
      destination = await this.port.createSubscription({ planId: destinationPlanId, startAt: source.periodEnd, totalCount: 1, operationRef: input.operationRef });
      if (!/^sub_[A-Za-z0-9]+$/.test(destination.id) || !destination.hostedCheckoutUrl.startsWith("https://") ||
          !destination.startAt || destination.startAt.getTime() < source.periodEnd.getTime()) throw new Error("DESTINATION_FUTURE_START_INVALID");

      this.guard.reserve("AUTHORIZATION_ATTEMPT", 500);
      // Reserve the entire unexpected full-price collection risk before opening
      // hosted authorization; success cannot exceed the ₹310 process budget.
      this.guard.reserve("CAPTURED_COLLECTION", 20_000);
      const destinationAuth = await this.port.authorizeHostedSubscription({ subscriptionId: destination.id, hostedCheckoutUrl: destination.hostedCheckoutUrl, maximumAuthorizationMinor: 500 });
      this.guard.observeCapturedCollection(destinationAuth.capturedAmountMinor);
      if (!destinationAuth.authorized || (destinationAuth.capturedAmountMinor > 0 && !destinationAuth.capturedPaymentVerified)) throw new Error("DESTINATION_AUTH_OR_COLLECTION_UNEXPECTED");
      if (destinationAuth.capturedAmountMinor !== 0) throw new Error("UNEXPECTED_FULL_DESTINATION_COLLECTION_STOP");

      const sourceCancel = await this.cancel(source.id, true);
      const destinationCancel = await this.cancel(destination.id, false);
      if (!sourceCancel || !destinationCancel) return this.result("RECONCILIATION_REQUIRED", sourcePlanId, destinationPlanId, source.id, destination.id, "Cancellation/renewal prevention was not confirmed");
      return this.result("COMPLETED", sourcePlanId, destinationPlanId, source.id, destination.id);
    } catch (error) {
      failure = error instanceof Error ? error.message : "EXPERIMENT_FAILED";
      const cleanupConfirmed = await this.cleanup(source, destination);
      return this.result(cleanupConfirmed ? "STOPPED" : "RECONCILIATION_REQUIRED", sourcePlanId, destinationPlanId, source?.id ?? null, destination?.id ?? null, failure);
    }
  }

  private guardEnabled(): boolean {
    return this.enabled;
  }

  private async cancel(subscriptionId: string, atPeriodEnd: boolean): Promise<boolean> {
    if (this.cancellationAttempts.has(subscriptionId)) return false;
    this.cancellationAttempts.add(subscriptionId);
    this.guard.reserve("CANCELLATION");
    const result = await this.port.cancelSubscription({ subscriptionId, atPeriodEnd });
    return result.cancellationConfirmed && result.renewalsPrevented;
  }

  private async cleanup(source: LifecycleExperimentSubscription | null, destination: LifecycleExperimentSubscription | null): Promise<boolean> {
    let ok = true;
    for (const item of [source, destination]) {
      if (!item) continue;
      try { ok = await this.cancel(item.id, item === source) && ok; } catch { ok = false; }
    }
    return ok;
  }

  private result(status: LifecycleExperimentResult["status"], sourcePlanId: string | null, destinationPlanId: string | null,
    sourceSubscriptionId: string | null, destinationSubscriptionId: string | null, reason?: string): LifecycleExperimentResult {
    return { status, sourcePlanId, destinationPlanId, sourceSubscriptionId, destinationSubscriptionId, counters: this.guard.snapshot(), ...(reason ? { reason } : {}) };
  }
}
