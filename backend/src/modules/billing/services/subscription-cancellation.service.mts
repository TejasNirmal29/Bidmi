import { cancellationPolicyBlockers, type CommercialPolicy } from "../domain/commercial-policy.mts";
import type { BillingSubscriptionStatus } from "../domain/subscription-state.mts";
import type { RazorpaySubscriptionSnapshot } from "../ports/billing-ports.mts";
import { ProviderOperationReconciliationRequiredError } from "../providers/razorpay/provider-operation-store.mts";

export interface CancellationTarget {
  id: string;
  organizationId: string;
  status: BillingSubscriptionStatus;
  version: number;
  razorpaySubscriptionId: string | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  providerStatus?: string | null;
}

export interface SubscriptionCancellationRepository {
  find(organizationId: string, subscriptionId?: string): Promise<CancellationTarget | null>;
  applyVerified(input: {
    target: CancellationTarget;
    status: "SCHEDULED_CANCELLATION" | "CANCELED";
    effectiveAt: Date | null;
    operationId: string;
    idempotencyKey: string;
    approvalRef: string;
  }): Promise<{ status: BillingSubscriptionStatus; effectiveAt: Date | null; replayed: boolean }>;
}

export interface CancellationOperation {
  cancelSubscription(input: {
    organizationId: string;
    subscriptionId: string;
    atPeriodEnd: boolean;
    idempotencyKey: string;
  }): Promise<{ operationId: string; snapshot: RazorpaySubscriptionSnapshot; replayed: boolean }>;
}

export class SubscriptionCancellationError extends Error {
  constructor(readonly statusCode: number, message: string, readonly blockers: string[] = []) {
    super(message);
    this.name = "SubscriptionCancellationError";
  }
}

export class SubscriptionCancellationService {
  constructor(
    private readonly repository: SubscriptionCancellationRepository,
    private readonly operations: CancellationOperation,
    private readonly policy: CommercialPolicy,
    private readonly providerTestModeApproved: boolean,
  ) {}

  async preview(organizationId: string) {
    const target = await this.repository.find(organizationId);
    const blockers = cancellationPolicyBlockers(this.policy);
    if (!this.providerTestModeApproved) blockers.push("Razorpay test-mode cancellation is not approved");
    if (!target) blockers.push("no Core subscription exists for this organization");
    else {
      if (target.providerStatus?.toLowerCase() === "completed") {
        blockers.push("This finite-term subscription has completed its authorized billing cycles and will not renew automatically. Paid access remains active until the end of your billing period without cancellation.");
      }
      if (!target.razorpaySubscriptionId && target.status !== "PENDING_AUTHORIZATION") blockers.push("subscription has no verified provider reference");
      if (!["PENDING_AUTHORIZATION", "ACTIVE", "PAST_DUE", "SCHEDULED_CANCELLATION"].includes(target.status)) blockers.push("subscription state cannot be canceled");
      if (target.status === "SCHEDULED_CANCELLATION" || target.cancelAtPeriodEnd) blockers.push("cancellation is already scheduled");
    }
    const isPending = target?.status === "PENDING_AUTHORIZATION";
    return {
      allowed: blockers.length === 0,
      status: target?.status ?? null,
      effectiveTiming: isPending && !target?.razorpaySubscriptionId ? "IMMEDIATE" : this.policy.cancellation.effectiveTiming,
      currentPeriodEnd: target?.currentPeriodEnd ?? null,
      blockers,
    };
  }

  async request(input: { organizationId: string; idempotencyKey: string }) {
    if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 200) throw new SubscriptionCancellationError(400, "A valid Idempotency-Key header is required");
    const preview = await this.preview(input.organizationId);
    if (!preview.allowed) throw new SubscriptionCancellationError(409, "Cancellation is unavailable under the current approved policy", preview.blockers);
    const target = await this.repository.find(input.organizationId);
    if (!target) throw new SubscriptionCancellationError(404, "Core subscription was not found");
    const isPending = target.status === "PENDING_AUTHORIZATION";
    if (!target.razorpaySubscriptionId) {
      if (isPending) {
        const result = await this.repository.applyVerified({
          target,
          status: "CANCELED",
          effectiveAt: null,
          operationId: `local-pending-void:${input.idempotencyKey}`,
          idempotencyKey: input.idempotencyKey,
          approvalRef: this.policy.cancellation.decisionRef || "LOCAL_TEST_SANDBOX_VOID_UNCONFIRMED_PENDING",
        });
        return { ...result, operationId: `local-pending-void:${input.idempotencyKey}` };
      }
      throw new SubscriptionCancellationError(404, "Core subscription was not found");
    }
    const atPeriodEnd = this.policy.cancellation.effectiveTiming === "PERIOD_END";
    let operation: Awaited<ReturnType<CancellationOperation["cancelSubscription"]>>;
    try {
      operation = await this.operations.cancelSubscription({
        organizationId: input.organizationId,
        subscriptionId: target.razorpaySubscriptionId,
        atPeriodEnd,
        idempotencyKey: input.idempotencyKey,
      });
    } catch (error: any) {
      if (error instanceof ProviderOperationReconciliationRequiredError) {
        const blocker = "A previous cancellation attempt is unresolved and must be reconciled with Razorpay before another request";
        throw new SubscriptionCancellationError(409, `${blocker}.`, [blocker]);
      }
      throw error;
    }
    const provider = operation.snapshot;
    if (provider.subscriptionId !== target.razorpaySubscriptionId) throw new SubscriptionCancellationError(503, "Provider cancellation identity could not be confirmed");
    const providerPeriodEnd = target.currentPeriodEnd ?? provider.currentPeriodEnd ?? null;
    let nextStatus: "SCHEDULED_CANCELLATION" | "CANCELED";
    let effectiveAt: Date | null;
    if (atPeriodEnd) {
      if (provider.status.toLowerCase() === "cancelled") {
        // The provider may report cancellation already effective; do not defer it internally.
        nextStatus = "CANCELED";
        effectiveAt = null;
      } else if (provider.hasScheduledChanges === true && provider.changeScheduledAt && providerPeriodEnd &&
        Math.abs(provider.changeScheduledAt.getTime() - providerPeriodEnd.getTime()) < 60_000) {
        nextStatus = "SCHEDULED_CANCELLATION";
        effectiveAt = providerPeriodEnd;
      } else {
        const blocker = provider.status.toLowerCase() !== "active"
          ? `Razorpay reports subscription status ${provider.status}; it is not in a state that confirms period-end cancellation`
          : provider.hasScheduledChanges !== true
            ? "Razorpay still reports no scheduled cancellation; local cancellation was not applied"
            : !provider.changeScheduledAt
              ? "Razorpay did not return the scheduled cancellation effective date"
              : !providerPeriodEnd
                ? "Razorpay did not return a verified current billing period end"
                : "Razorpay scheduled a change for a date different from the verified billing period end";
        throw new SubscriptionCancellationError(409, `${blocker}. Check the Test Mode subscription in Razorpay before retrying.`, [blocker]);
      }
    } else {
      if (provider.status.toLowerCase() !== "cancelled") {
        const blocker = `Razorpay still reports subscription status ${provider.status}; immediate cancellation is not confirmed`;
        throw new SubscriptionCancellationError(409, `${blocker}. No local cancellation was applied.`, [blocker]);
      }
      nextStatus = "CANCELED";
      effectiveAt = null;
    }
    const result = await this.repository.applyVerified({
      target,
      status: nextStatus,
      effectiveAt,
      operationId: operation.operationId,
      idempotencyKey: `cancellation:${operation.operationId}`,
      approvalRef: this.policy.cancellation.decisionRef!,
    });
    return { ...result, operationId: operation.operationId };
  }
}
