import { createHash } from "node:crypto";
import type { RazorpaySubscriptionProvider } from "../../ports/billing-ports.mts";
import type { BillingProviderMode } from "./config.mts";
import { PostgresBillingProviderOperationStore, ProviderOperationReconciliationRequiredError, type BillingProviderOperation } from "./provider-operation-store.mts";
import { RazorpayProviderError } from "./razorpay-provider.mts";
import type { RazorpaySubscriptionSnapshot } from "../../ports/billing-ports.mts";

function fingerprint(input: unknown): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

function scheduledPlanIds(response: Record<string, unknown>): string[] {
  const changes = Array.isArray(response.items) ? response.items.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    : Array.isArray(response.scheduled_changes) ? response.scheduled_changes.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
      : [response];
  return changes.flatMap((change) => {
  const plan = typeof change.plan === "object" && change.plan !== null
    ? change.plan as Record<string, unknown> : null;
  const subscription = typeof change.subscription === "object" && change.subscription !== null
    ? change.subscription as Record<string, unknown> : null;
  const entity = typeof change.entity === "object" && change.entity !== null
    ? change.entity as Record<string, unknown> : null;
  const candidate = change.plan_id ?? plan?.id ?? subscription?.plan_id ?? entity?.plan_id;
    return typeof candidate === "string" && /^plan_[A-Za-z0-9]+$/.test(candidate) ? [candidate] : [];
  });
}

export class RazorpaySubscriptionOperationService {
  constructor(
    private readonly store: PostgresBillingProviderOperationStore,
    private readonly provider: RazorpaySubscriptionProvider,
    private readonly providerMode: BillingProviderMode,
  ) {}

  async requireSubscriptionAttachmentReconciliation(operationId: string): Promise<void> {
    await this.store.requireSubscriptionAttachmentReconciliation(operationId, "PROVIDER_SUBSCRIPTION_CREATED_BUT_LOCAL_ATTACHMENT_FAILED");
  }

  async createSubscription(input: { organizationId: string; razorpayPlanId: string; totalCount: number; idempotencyKey: string; startAt?: Date }): Promise<{ operationId: string; subscriptionId: string; status: string; planId?: string; startAt?: Date | null; shortUrl?: string | null; replayed: boolean }> {
    const requestFingerprint = fingerprint({ planId: input.razorpayPlanId, totalCount: input.totalCount, startAt: input.startAt?.toISOString() ?? null });
    const persistedMode = this.providerMode === "razorpay_test" ? "RAZORPAY_TEST" : this.providerMode === "razorpay_live" ? "RAZORPAY_LIVE" : "DISABLED";
    const reservation = {
      organizationId: input.organizationId,
      product: "BIDMI_CORE",
      operationType: "SUBSCRIPTION_CREATE",
      providerMode: persistedMode,
      requestFingerprint,
    } as const;
    const retryKey = createHash("sha256").update(input.idempotencyKey).digest("hex").slice(0, 40);
    let reserved = await this.store.reserve({ ...reservation, idempotencyKey: input.idempotencyKey });
    let retryAttempt = 0;
    while (!reserved.created) {
      const op = reserved.operation;
      if (op.state === "SUCCEEDED" && op.providerObjectId) {
        const existing = await this.provider.fetchSubscription(op.providerObjectId);
        return { operationId: op.id, subscriptionId: existing.subscriptionId, status: existing.status, planId: existing.planId, startAt: existing.startAt, replayed: true };
      }
      // Only a definite provider rejection may be retried. Network failures,
      // timeouts, 408 and 5xx responses are ambiguous and remain operator-gated.
      if (op.state !== "FAILED" || retryAttempt >= 3) throw new ProviderOperationReconciliationRequiredError(op.id);
      retryAttempt += 1;
      reserved = await this.store.reserve({
        ...reservation,
        idempotencyKey: `retry:${retryKey}:${retryAttempt}`,
      });
    }

    const op = reserved.operation;
    await this.store.markSubmitted(op.id);
    try {
      const created = await this.provider.createSubscription({
        razorpayPlanId: input.razorpayPlanId,
        totalCount: input.totalCount,
        idempotencyKey: `${input.organizationId}:${input.idempotencyKey}`,
        ...(input.startAt ? { startAt: input.startAt } : {}),
      });
      await this.store.markSucceeded(op.id, created.subscriptionId);
      return { operationId: op.id, ...created, replayed: false };
    } catch (error) {
      if (this.isAmbiguous(error)) await this.store.markAmbiguous(op.id, this.errorCategory(error));
      else await this.store.markFailed(op.id, this.errorCategory(error));
      throw error;
    }
  }

  async cancelSubscription(input: {
    organizationId: string;
    subscriptionId: string;
    atPeriodEnd: boolean;
    idempotencyKey: string;
  }): Promise<{ operationId: string; snapshot: RazorpaySubscriptionSnapshot; replayed: boolean }> {
    const requestFingerprint = fingerprint({ subscriptionId: input.subscriptionId, atPeriodEnd: input.atPeriodEnd });
    const persistedMode = this.providerMode === "razorpay_test" ? "RAZORPAY_TEST" : this.providerMode === "razorpay_live" ? "RAZORPAY_LIVE" : "DISABLED";
    const reservation = {
      organizationId: input.organizationId,
      product: "BIDMI_CORE",
      operationType: "SUBSCRIPTION_CANCEL",
      providerMode: persistedMode,
      requestFingerprint,
      targetProviderObjectId: input.subscriptionId,
      deduplicateFingerprint: true,
    } as const;
    const retryKey = createHash("sha256").update(input.idempotencyKey).digest("hex").slice(0, 40);
    let reserved = await this.store.reserve({ ...reservation, idempotencyKey: input.idempotencyKey });
    let retryAttempt = 0;
    // A definite 4xx rejection proves Razorpay did not accept the mutation, so
    // it is safe to create a fresh durable attempt. Ambiguous network outcomes
    // must be read back first and are never blindly reposted.
    while (!reserved.created && reserved.operation.state === "FAILED" && retryAttempt < 3) {
      retryAttempt += 1;
      reserved = await this.store.reserve({ ...reservation, idempotencyKey: `retry:${retryKey}:${retryAttempt}` });
    }
    const operation = reserved.operation;
    if (!reserved.created) {
      if (operation.targetProviderObjectId !== input.subscriptionId) {
        throw new ProviderOperationReconciliationRequiredError(operation.id);
      }
      const snapshot = await this.provider.fetchSubscription(input.subscriptionId);
      if (snapshot.subscriptionId !== input.subscriptionId) throw new ProviderOperationReconciliationRequiredError(operation.id);
      if (!this.cancellationConfirmed(snapshot, input.atPeriodEnd) &&
        !(input.atPeriodEnd && snapshot.status.toLowerCase() === "active" && snapshot.currentPeriodEnd != null)) {
        if (operation.state === "SUCCEEDED") {
          await this.store.markSucceededMismatch(operation.id, "Provider read-back did not show the requested cancellation state");
        }
        throw new ProviderOperationReconciliationRequiredError(operation.id);
      }
      if (operation.state !== "SUCCEEDED") {
        if (operation.state !== "AMBIGUOUS" && operation.state !== "RECONCILIATION_REQUIRED") {
          throw new ProviderOperationReconciliationRequiredError(operation.id);
        }
        await this.store.markReconciliation(operation.id, {
          status: "RECONCILED", note: "Razorpay read-back confirmed subscription cancellation",
        });
      }
      return { operationId: operation.id, snapshot, replayed: true };
    }

    await this.store.markSubmitted(operation.id);
    let beforeCancellation: RazorpaySubscriptionSnapshot;
    try {
      beforeCancellation = await this.provider.fetchSubscription(input.subscriptionId);
    } catch (error) {
      // A failed preflight GET proves no cancellation POST was sent. Keep this
      // as a definite retryable failure rather than an ambiguous mutation.
      await this.store.markFailed(operation.id, this.errorCategory(error));
      throw error;
    }
    if (beforeCancellation.subscriptionId !== input.subscriptionId) {
      await this.store.markAmbiguous(operation.id, "PROVIDER_SUBSCRIPTION_ID_MISMATCH");
      throw new ProviderOperationReconciliationRequiredError(operation.id);
    }
    if (this.cancellationConfirmed(beforeCancellation, input.atPeriodEnd)) {
      await this.store.markSucceeded(operation.id, null, input.subscriptionId);
      return { operationId: operation.id, snapshot: beforeCancellation, replayed: false };
    }

    try {
      const cancelSnapshot = await this.provider.cancelSubscription(input.subscriptionId, input.atPeriodEnd);
      const snapshot = await this.provider.fetchSubscription(input.subscriptionId);
      if (snapshot.subscriptionId !== input.subscriptionId) throw new ProviderOperationReconciliationRequiredError(operation.id);
      // Razorpay does not expose a pending period-end cancellation in
      // has_scheduled_changes; that field describes pending plan updates.
      // Its successful cancel response is the scheduling evidence. Bind that
      // response to the same subscription and billing period on read-back.
      const acceptedPeriodEnd = input.atPeriodEnd &&
        cancelSnapshot.subscriptionId === input.subscriptionId &&
        cancelSnapshot.status?.toLowerCase() === "active" &&
        cancelSnapshot.currentPeriodEnd != null &&
        snapshot.status.toLowerCase() === "active" &&
        snapshot.currentPeriodEnd?.getTime() === cancelSnapshot.currentPeriodEnd.getTime();
      if (!acceptedPeriodEnd && !this.cancellationConfirmed(snapshot, input.atPeriodEnd)) {
        await this.store.markAmbiguous(operation.id, "PROVIDER_STATE_NOT_CONFIRMED");
        throw new ProviderOperationReconciliationRequiredError(operation.id);
      }
      await this.store.markSucceeded(operation.id, null, input.subscriptionId);
      return { operationId: operation.id, snapshot, replayed: false };
    } catch (error) {
      if (error instanceof ProviderOperationReconciliationRequiredError) throw error;
      if (this.isAmbiguous(error)) await this.store.markAmbiguous(operation.id, this.errorCategory(error));
      else await this.store.markFailed(operation.id, this.errorCategory(error));
      throw error;
    }
  }

  async updateSubscription(input: {
    organizationId: string;
    subscriptionId: string;
    planId: string;
    scheduleChangeAt: "now" | "cycle_end";
    idempotencyKey: string;
  }): Promise<{ operationId: string; snapshot: RazorpaySubscriptionSnapshot; replayed: boolean }> {
    if (!this.provider.updateSubscription) throw new Error("Razorpay subscription updates are unavailable");
    if (input.scheduleChangeAt === "cycle_end" && !this.provider.fetchScheduledSubscriptionChanges) {
      throw new Error("Razorpay scheduled-plan read-back is unavailable");
    }
    const requestFingerprint = fingerprint({ subscriptionId: input.subscriptionId, planId: input.planId, scheduleChangeAt: input.scheduleChangeAt });
    const persistedMode = this.providerMode === "razorpay_test" ? "RAZORPAY_TEST" : this.providerMode === "razorpay_live" ? "RAZORPAY_LIVE" : "DISABLED";
    const reserved = await this.store.reserve({
      organizationId: input.organizationId,
      product: "BIDMI_CORE",
      operationType: "SUBSCRIPTION_UPDATE",
      idempotencyKey: input.idempotencyKey,
      providerMode: persistedMode,
      requestFingerprint,
      targetProviderObjectId: input.subscriptionId,
      deduplicateFingerprint: true,
    });
    const operation = reserved.operation;
    if (!reserved.created) {
      if (operation.state !== "SUCCEEDED" || operation.targetProviderObjectId !== input.subscriptionId) throw new ProviderOperationReconciliationRequiredError(operation.id);
      const snapshot = await this.provider.fetchSubscription(input.subscriptionId);
      if (snapshot.subscriptionId !== input.subscriptionId) throw new ProviderOperationReconciliationRequiredError(operation.id);
      const scheduledTargetPlanIds = input.scheduleChangeAt === "cycle_end"
        ? scheduledPlanIds(await this.provider.fetchScheduledSubscriptionChanges!(input.subscriptionId))
        : [];
      if (input.scheduleChangeAt === "now"
        ? snapshot.planId !== input.planId
        : !snapshot.hasScheduledChanges || !scheduledTargetPlanIds.includes(input.planId)) {
        await this.store.markSucceededMismatch(operation.id, "Razorpay read-back no longer matches the requested plan change");
        throw new ProviderOperationReconciliationRequiredError(operation.id);
      }
      return { operationId: operation.id, snapshot, replayed: true };
    }
    await this.store.markSubmitted(operation.id);
    try {
      await this.provider.updateSubscription(input.subscriptionId, { planId: input.planId, scheduleChangeAt: input.scheduleChangeAt });
      const snapshot = await this.provider.fetchSubscription(input.subscriptionId);
      const scheduledTargetPlanIds = input.scheduleChangeAt === "cycle_end"
        ? scheduledPlanIds(await this.provider.fetchScheduledSubscriptionChanges!(input.subscriptionId))
        : [];
      const confirmed = snapshot.subscriptionId === input.subscriptionId && snapshot.status.toLowerCase() === "active" &&
        (input.scheduleChangeAt === "now"
          ? snapshot.planId === input.planId
          : snapshot.hasScheduledChanges === true && snapshot.changeScheduledAt != null && scheduledTargetPlanIds.includes(input.planId));
      if (!confirmed) {
        await this.store.markAmbiguous(operation.id, "PROVIDER_STATE_NOT_CONFIRMED");
        throw new ProviderOperationReconciliationRequiredError(operation.id);
      }
      await this.store.markSucceeded(operation.id, null, input.subscriptionId);
      return { operationId: operation.id, snapshot, replayed: false };
    } catch (error) {
      if (error instanceof ProviderOperationReconciliationRequiredError) throw error;
      if (this.isAmbiguous(error)) await this.store.markAmbiguous(operation.id, this.errorCategory(error));
      else await this.store.markFailed(operation.id, this.errorCategory(error));
      throw error;
    }
  }

  async cancelScheduledSubscriptionChanges(input: {
    organizationId: string;
    subscriptionId: string;
    idempotencyKey: string;
  }): Promise<{ operationId: string; snapshot: RazorpaySubscriptionSnapshot; replayed: boolean }> {
    if (!this.provider.cancelScheduledSubscriptionChanges) throw new Error("Razorpay scheduled changes are unavailable");
    const requestFingerprint = fingerprint({ subscriptionId: input.subscriptionId, action: "cancel_scheduled_changes" });
    const persistedMode = this.providerMode === "razorpay_test" ? "RAZORPAY_TEST" : this.providerMode === "razorpay_live" ? "RAZORPAY_LIVE" : "DISABLED";
    const reserved = await this.store.reserve({
      organizationId: input.organizationId, product: "BIDMI_CORE", operationType: "SUBSCRIPTION_UPDATE",
      idempotencyKey: input.idempotencyKey, providerMode: persistedMode, requestFingerprint,
      targetProviderObjectId: input.subscriptionId, deduplicateFingerprint: true,
    });
    const operation = reserved.operation;
    if (!reserved.created) {
      if (operation.state !== "SUCCEEDED" || operation.targetProviderObjectId !== input.subscriptionId) throw new ProviderOperationReconciliationRequiredError(operation.id);
      const snapshot = await this.provider.fetchSubscription(input.subscriptionId);
      if (snapshot.subscriptionId !== input.subscriptionId || snapshot.hasScheduledChanges) throw new ProviderOperationReconciliationRequiredError(operation.id);
      return { operationId: operation.id, snapshot, replayed: true };
    }
    await this.store.markSubmitted(operation.id);
    try {
      await this.provider.cancelScheduledSubscriptionChanges(input.subscriptionId);
      const snapshot = await this.provider.fetchSubscription(input.subscriptionId);
      if (snapshot.subscriptionId !== input.subscriptionId || snapshot.hasScheduledChanges) {
        await this.store.markAmbiguous(operation.id, "PROVIDER_STATE_NOT_CONFIRMED");
        throw new ProviderOperationReconciliationRequiredError(operation.id);
      }
      await this.store.markSucceeded(operation.id, null, input.subscriptionId);
      return { operationId: operation.id, snapshot, replayed: false };
    } catch (error) {
      if (error instanceof ProviderOperationReconciliationRequiredError) throw error;
      if (this.isAmbiguous(error)) await this.store.markAmbiguous(operation.id, this.errorCategory(error));
      else await this.store.markFailed(operation.id, this.errorCategory(error));
      throw error;
    }
  }

  private cancellationConfirmed(snapshot: RazorpaySubscriptionSnapshot, atPeriodEnd: boolean): boolean {
    const status = snapshot.status.toLowerCase();
    return status === "cancelled" || status === "completed";
  }

  private isAmbiguous(error: unknown): boolean {
    return !(error instanceof RazorpayProviderError) || error.statusCode === undefined || error.statusCode >= 500 || error.statusCode === 408;
  }

  private errorCategory(error: unknown): string {
    if (error instanceof RazorpayProviderError) return error.statusCode ? `HTTP_${error.statusCode}` : "NETWORK_OR_TIMEOUT";
    return "UNEXPECTED_PROVIDER_FAILURE";
  }
}

export function isProviderOperation(row: unknown): row is BillingProviderOperation {
  return typeof row === "object" && row !== null && "id" in row && "state" in row;
}
