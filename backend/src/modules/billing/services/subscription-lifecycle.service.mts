import { transitionSubscription, type BillingSubscriptionStatus, type SubscriptionTransitionContext } from "../domain/subscription-state.mts";
import type { SubscriptionLifecycleStore } from "../ports/billing-ports.mts";

export class SubscriptionNotFoundError extends Error {
  constructor() {
    super("Subscription not found");
    this.name = "SubscriptionNotFoundError";
  }
}

export class SubscriptionConcurrencyError extends Error {
  constructor() {
    super("Subscription changed concurrently; reload and retry");
    this.name = "SubscriptionConcurrencyError";
  }
}

/**
 * Domain orchestration only. Persistence must atomically compare status/version,
 * insert history, and claim idempotencyKey; this service never changes Plan or
 * Organization.planId. A verified event processor supplies provider evidence.
 */
export class SubscriptionLifecycleService {
  constructor(private readonly store: SubscriptionLifecycleStore) {}

  async transition(input: {
    organizationId: string;
    subscriptionId: string;
    targetStatus: BillingSubscriptionStatus;
    expectedVersion: number;
    idempotencyKey: string;
    context: SubscriptionTransitionContext;
    reason?: string;
  }) {
    if (!input.idempotencyKey.trim()) throw new TypeError("A non-empty idempotency key is required");
    const replay = await this.store.findTransitionReplay(
      input.organizationId,
      input.subscriptionId,
      input.idempotencyKey,
    );
    if (replay) return { ...replay, replayed: true };

    const current = await this.store.findForOrganization(input.organizationId, input.subscriptionId);
    if (!current) throw new SubscriptionNotFoundError();
    if (current.version !== input.expectedVersion) throw new SubscriptionConcurrencyError();

    const transition = transitionSubscription(
      current.status,
      input.targetStatus,
      current.version,
      input.context,
    );
    if (!transition.changed) {
      return { status: current.status, version: current.version, replayed: true };
    }

    return this.store.commitTransition({
      organizationId: input.organizationId,
      subscriptionId: input.subscriptionId,
      expectedStatus: current.status,
      expectedVersion: current.version,
      nextStatus: transition.to,
      source: input.context.source,
      idempotencyKey: input.idempotencyKey,
      reason: input.reason,
    });
  }
}
