import type { CommercialPolicy } from "../domain/commercial-policy.mts";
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
    source?: "CUSTOMER_REQUEST" | "PLATFORM_ADMIN_OVERRIDE";
    reason?: string;
  }): Promise<{ status: BillingSubscriptionStatus; effectiveAt: Date | null; replayed: boolean }>;
}

export interface CancellationOperation {
  fetchSubscription?(subscriptionId: string): Promise<RazorpaySubscriptionSnapshot>;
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

  async preview(organizationId: string, options: { platformOverride?: boolean; subscriptionId?: string } = {}) {
    const target = await this.repository.find(organizationId, options.subscriptionId);
    const blockers: string[] = [];
    if (!this.providerTestModeApproved) blockers.push("Razorpay is unavailable for this environment");
    if (!target) blockers.push("no Core subscription exists for this organization");
    else {
      if (target.providerStatus?.toLowerCase() === "completed") {
        blockers.push("This finite-term subscription has completed its authorized billing cycles and will not renew automatically. Paid access remains active until the end of your billing period without cancellation.");
      }
      const canVoidTrialLocally = options.platformOverride && target.status === "TRIALING" && !target.razorpaySubscriptionId;
      if (!target.razorpaySubscriptionId && target.status !== "PENDING_AUTHORIZATION" && !canVoidTrialLocally) blockers.push("subscription has no verified provider reference");
      const cancellableStates = ["PENDING_AUTHORIZATION", "ACTIVE", "PAST_DUE", "SCHEDULED_CANCELLATION"];
      if (options.platformOverride) cancellableStates.push("TRIALING");
      if (!cancellableStates.includes(target.status)) blockers.push("subscription state cannot be canceled");
      if ((target.status === "SCHEDULED_CANCELLATION" || target.cancelAtPeriodEnd) && !options.platformOverride) blockers.push("cancellation is already scheduled");
    }
    const canVoidLocally = target?.status === "PENDING_AUTHORIZATION" || (options.platformOverride && target?.status === "TRIALING");
    return {
      allowed: blockers.length === 0,
      status: target?.status ?? null,
      effectiveTiming: canVoidLocally ? "IMMEDIATE" : "PERIOD_END",
      currentPeriodEnd: target?.currentPeriodEnd ?? null,
      blockers,
    };
  }

  async request(input: {
    organizationId: string;
    idempotencyKey: string;
    atPeriodEnd?: boolean;
    source?: "CUSTOMER_REQUEST" | "PLATFORM_ADMIN_OVERRIDE";
    reason?: string;
    subscriptionId?: string;
    pendingCheckoutOnly?: boolean;
  }) {
    if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 200) throw new SubscriptionCancellationError(400, "A valid Idempotency-Key header is required");
    const source = input.source ?? "CUSTOMER_REQUEST";
    if (source === "PLATFORM_ADMIN_OVERRIDE" && !input.reason?.trim()) {
      throw new SubscriptionCancellationError(400, "A reason is required for an administrative subscription cancellation");
    }
    const preview = await this.preview(input.organizationId, {
      platformOverride: source === "PLATFORM_ADMIN_OVERRIDE",
      subscriptionId: input.subscriptionId,
    });
    if (!preview.allowed) throw new SubscriptionCancellationError(409, "Cancellation is unavailable right now", preview.blockers);
    const target = await this.repository.find(input.organizationId, input.subscriptionId);
    if (!target) throw new SubscriptionCancellationError(404, "Core subscription was not found");
    const pendingAuthorization = target.status === "PENDING_AUTHORIZATION";
    if (input.pendingCheckoutOnly && !pendingAuthorization) {
      throw new SubscriptionCancellationError(409, "This checkout is no longer awaiting authorization. Its subscription was left unchanged.");
    }
    const canVoidLocally = target.status === "PENDING_AUTHORIZATION" || (source === "PLATFORM_ADMIN_OVERRIDE" && target.status === "TRIALING");
    if (!target.razorpaySubscriptionId) {
      if (canVoidLocally) {
        const result = await this.repository.applyVerified({
          target,
          status: "CANCELED",
          effectiveAt: null,
          operationId: `local-${source === "PLATFORM_ADMIN_OVERRIDE" ? "platform-override" : "pending"}-void:${input.idempotencyKey}`,
          idempotencyKey: input.idempotencyKey,
          approvalRef: source === "PLATFORM_ADMIN_OVERRIDE"
            ? "PLATFORM_ADMIN_OVERRIDE"
            : this.policy.cancellation.decisionRef || "LOCAL_TEST_SANDBOX_VOID_UNCONFIRMED_PENDING",
          source,
          reason: input.reason?.trim(),
        });
        return { ...result, operationId: `local-${source === "PLATFORM_ADMIN_OVERRIDE" ? "platform-override" : "pending"}-void:${input.idempotencyKey}` };
      }
      throw new SubscriptionCancellationError(404, "Core subscription was not found");
    }
    let pendingProviderStatus: string | null = null;
    if ((pendingAuthorization || target.status === "ACTIVE") && this.operations.fetchSubscription) {
      let beforeCancellation: RazorpaySubscriptionSnapshot;
      try {
        beforeCancellation = await this.operations.fetchSubscription(target.razorpaySubscriptionId);
      } catch {
        throw new SubscriptionCancellationError(503, "Razorpay checkout status could not be refreshed. The subscription was left unchanged.");
      }
      if (beforeCancellation.subscriptionId !== target.razorpaySubscriptionId) {
        throw new SubscriptionCancellationError(503, "Razorpay returned a different subscription reference. The subscription was left unchanged.");
      }
      pendingProviderStatus = beforeCancellation.status.toLowerCase();
      if (pendingAuthorization) {
        if (pendingProviderStatus === "cancelled") {
          const operationId = `provider-already-cancelled:${beforeCancellation.subscriptionId}`;
          const result = await this.repository.applyVerified({
            target,
            status: "CANCELED",
            effectiveAt: null,
            operationId,
            idempotencyKey: `pending-checkout-void:${input.idempotencyKey}`,
            approvalRef: "UNPAID_CHECKOUT_VOID",
            source,
            reason: input.reason?.trim() || "Pending checkout was already cancelled by Razorpay",
          });
          return { ...result, operationId };
        }
        if (input.pendingCheckoutOnly && pendingProviderStatus !== "created") {
          throw new SubscriptionCancellationError(409, `Razorpay reports this checkout as ${beforeCancellation.status}; check payment status before taking another action. The subscription was left unchanged.`);
        }
        if (!input.pendingCheckoutOnly && pendingProviderStatus !== "created" && pendingProviderStatus !== "active") {
          throw new SubscriptionCancellationError(409, `Razorpay reports this checkout as ${beforeCancellation.status}; check payment status before taking another action. The subscription was left unchanged.`);
        }
      }
    } else if (pendingAuthorization && !this.operations.fetchSubscription && input.pendingCheckoutOnly) {
      throw new SubscriptionCancellationError(503, "Razorpay checkout status cannot be verified, so the pending order was left unchanged");
    }
    const isFutureAuthenticatedReplacement =
      !pendingAuthorization && target.status === "ACTIVE" && pendingProviderStatus === "authenticated";
    // Buyer cancellation remains period-end. Only an explicitly authorized
    // platform override may terminate a paid plan immediately. An unpaid
    // checkout has no paid period and is voided immediately after Razorpay
    // confirms it is still in the unauthorised "created" state. A future-start
    // authenticated replacement mandate is cancelled immediately at Razorpay
    // while keeping local paid access active through target.currentPeriodEnd.
    const atPeriodEnd = isFutureAuthenticatedReplacement
      ? false
      : source === "PLATFORM_ADMIN_OVERRIDE"
        ? input.atPeriodEnd === true
        : !pendingAuthorization || pendingProviderStatus !== "created";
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
      if (error instanceof SubscriptionCancellationError) throw error;
      throw new SubscriptionCancellationError(502, error?.providerDescription || error?.message || "Razorpay could not cancel the subscription right now. Please try again.");
    }
    const provider = operation.snapshot;
    if (provider.subscriptionId !== target.razorpaySubscriptionId) throw new SubscriptionCancellationError(503, "Provider cancellation identity could not be confirmed");
    const providerPeriodEnd = target.currentPeriodEnd ?? provider.currentPeriodEnd ?? null;
    let nextStatus: "SCHEDULED_CANCELLATION" | "CANCELED";
    let effectiveAt: Date | null;
    if (isFutureAuthenticatedReplacement) {
      if (provider.status.toLowerCase() !== "cancelled") {
        const blocker = `Razorpay still reports subscription status ${provider.status}; future mandate cancellation is not confirmed`;
        throw new SubscriptionCancellationError(409, `${blocker}. No local cancellation was applied.`, [blocker]);
      }
      if (providerPeriodEnd && providerPeriodEnd.getTime() > Date.now()) {
        nextStatus = "SCHEDULED_CANCELLATION";
        effectiveAt = providerPeriodEnd;
      } else {
        nextStatus = "CANCELED";
        effectiveAt = null;
      }
    } else if (atPeriodEnd) {
      if (provider.status.toLowerCase() === "cancelled") {
        // Some provider responses use a terminal status immediately after an
        // accepted period-end cancellation. Keep access through a matching,
        // provider-confirmed paid period; otherwise treat it as ended now.
        if (provider.currentPeriodEnd && providerPeriodEnd &&
          Math.abs(provider.currentPeriodEnd.getTime() - providerPeriodEnd.getTime()) < 60_000 &&
          providerPeriodEnd.getTime() > Date.now()) {
          nextStatus = "SCHEDULED_CANCELLATION";
          effectiveAt = providerPeriodEnd;
        } else {
          nextStatus = "CANCELED";
          effectiveAt = null;
        }
      } else if (provider.status.toLowerCase() === "active" && provider.currentPeriodEnd && providerPeriodEnd &&
        Math.abs(provider.currentPeriodEnd.getTime() - providerPeriodEnd.getTime()) < 60_000) {
        // The successful, durable cancel operation is the provider evidence.
        // Razorpay's active read-back does not expose a pending cancellation.
        nextStatus = "SCHEDULED_CANCELLATION";
        effectiveAt = providerPeriodEnd;
      } else {
        const blocker = provider.status.toLowerCase() !== "active"
          ? `Razorpay reports subscription status ${provider.status}; it is not in a state that confirms period-end cancellation`
          : !provider.currentPeriodEnd || !providerPeriodEnd
            ? "Razorpay did not return a verified current billing period end"
            : "Razorpay billing period differs from the recorded paid period";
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
      approvalRef: source === "PLATFORM_ADMIN_OVERRIDE"
        ? "PLATFORM_ADMIN_OVERRIDE"
        : pendingAuthorization ? "UNPAID_CHECKOUT_VOID" : this.policy.cancellation.decisionRef!,
      source,
      reason: input.reason?.trim() || (pendingAuthorization ? "Pending checkout cancelled before authorization" : undefined),
    });
    return { ...result, operationId: operation.operationId };
  }
}
