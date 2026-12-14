import type {
  UpgradeCollectionMethod,
  UpgradeProviderMutationPort,
} from "../../services/automatic-upgrade-preparation.mts";
import type { RazorpaySubscriptionInvoice } from "./razorpay-provider.mts";
import { assessRazorpaySubscriptionUpdate, type RazorpayMandateKind } from "./subscription-update-capabilities.mts";

export interface RazorpaySubscriptionSnapshot {
  id: string;
  planId: string;
  status: string;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  chargeAt?: Date | null;
  remainingCount?: number | null;
  totalCount?: number | null;
  paidCount?: number | null;
  raw?: Record<string, unknown>;
}

export interface RazorpayUpgradeClient {
  fetchSubscription(subscriptionId: string): Promise<RazorpaySubscriptionSnapshot>;
  fetchUpdateCapability(subscriptionId: string): Promise<{
    mandateKind: RazorpayMandateKind;
    merchantInternationalCardUpdatesEnabled: boolean | null;
    currencySupportedForInternationalRecurring: boolean | null;
  }>;
  updateSubscription(
    subscriptionId: string,
    input: { planId: string; scheduleChangeAt?: "now" | "cycle_end" },
  ): Promise<RazorpaySubscriptionSnapshot>;
  fetchSubscriptionInvoices(subscriptionId: string, count?: number, skip?: number): Promise<RazorpaySubscriptionInvoice[]>;
}

export class RazorpayUpgradeAdapterError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly ambiguous: boolean = false,
  ) {
    super(message);
    this.name = "RazorpayUpgradeAdapterError";
  }
}

function requirePeriod(snapshot: RazorpaySubscriptionSnapshot): { start: Date; end: Date } {
  const start = snapshot.currentPeriodStart;
  const end = snapshot.currentPeriodEnd;
  if (!(start instanceof Date) || !(end instanceof Date) || !Number.isFinite(start.getTime()) ||
      !Number.isFinite(end.getTime()) || start.getTime() >= end.getTime()) {
    throw new RazorpayUpgradeAdapterError("AUTHORITATIVE_BILLING_PERIOD_MISSING", "Provider did not return a valid authoritative billing period");
  }
  return { start, end };
}

/**
 * Disabled-by-default Razorpay adapter for immediate subscription upgrades.
 * Never creates a separate differential order on top of provider-managed
 * proration only for confirmed eligible international-card accounts, and reconciles
 * ambiguous results via read-only fetchSubscription + fetchSubscriptionInvoices.
 */
export class RazorpayUpgradeAdapter implements UpgradeProviderMutationPort {
  constructor(
    private readonly client: RazorpayUpgradeClient,
    private readonly enabled: boolean = false,
  ) {}

  async updateSubscription(input: {
    operationId: string;
    idempotencyKey: string;
    providerSubscriptionId: string;
    expectedSourcePlanId: string;
    destinationPlanId: string;
    collectionMethod: UpgradeCollectionMethod;
    amountMinor: number;
    currency: "INR";
  }): Promise<{
    providerSubscriptionId: string;
    planId: string;
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
    chargePaymentId: string | null;
  }> {
    if (!this.enabled) {
      throw new RazorpayUpgradeAdapterError(
        "UPGRADE_PROVIDER_ADAPTER_DISABLED",
        "Razorpay automatic upgrade adapter is disabled pending authorization",
      );
    }
    if (input.currency !== "INR") {
      throw new RazorpayUpgradeAdapterError("UNSUPPORTED_CURRENCY", "Only INR upgrades are supported");
    }
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 0) {
      throw new RazorpayUpgradeAdapterError("INVALID_AMOUNT", "amountMinor must be a non-negative integer");
    }
    if (input.collectionMethod !== "PROVIDER_MANAGED_PRORATION") {
      throw new RazorpayUpgradeAdapterError(
        "UNSUPPORTED_COLLECTION_METHOD",
        "Separate differential order collection is forbidden while provider-managed proration is active",
      );
    }

    const [current, capabilityEvidence] = await Promise.all([
      this.client.fetchSubscription(input.providerSubscriptionId),
      this.client.fetchUpdateCapability(input.providerSubscriptionId),
    ]);
    const capability = assessRazorpaySubscriptionUpdate({
      mandateKind: capabilityEvidence.mandateKind,
      subscriptionStatus: current.status,
      merchantInternationalCardUpdatesEnabled: capabilityEvidence.merchantInternationalCardUpdatesEnabled ?? undefined,
      currencySupportedForInternationalRecurring: capabilityEvidence.currencySupportedForInternationalRecurring ?? undefined,
    });
    if (!capability.eligible) {
      throw new RazorpayUpgradeAdapterError(capability.reason, `Razorpay in-place subscription update is unavailable: ${capability.mode}`);
    }
    if (current.id !== input.providerSubscriptionId) {
      throw new RazorpayUpgradeAdapterError("PROVIDER_SUBSCRIPTION_ID_MISMATCH", "Provider returned a different subscription identity");
    }
    const currentPeriod = requirePeriod(current);
    if (current.planId === input.destinationPlanId) {
      // Read-only recovery. An arbitrary latest paid invoice is not proof that this
      // operation's proration was collected; force payment reconciliation instead.
      return {
        providerSubscriptionId: current.id,
        planId: current.planId,
        currentPeriodStart: currentPeriod.start,
        currentPeriodEnd: currentPeriod.end,
        chargePaymentId: null,
      };
    }

    if (current.planId !== input.expectedSourcePlanId) {
      throw new RazorpayUpgradeAdapterError(
        "SOURCE_PLAN_MISMATCH",
        `Expected source plan ${input.expectedSourcePlanId}, found ${current.planId}`,
      );
    }

    try {
      const updated = await this.client.updateSubscription(input.providerSubscriptionId, {
        planId: input.destinationPlanId,
        scheduleChangeAt: "now",
      });
      if (updated.id !== input.providerSubscriptionId || updated.planId !== input.destinationPlanId) {
        throw new Error("Provider update response does not match the requested subscription and destination plan");
      }
      const updatedPeriod = requirePeriod(updated);
      if (updatedPeriod.start.getTime() !== currentPeriod.start.getTime() || updatedPeriod.end.getTime() !== currentPeriod.end.getTime()) {
        throw new Error("Provider update changed the authorized billing period; reconciliation required");
      }
      // Subscription invoice lists are not operation-bound. Do not use their latest
      // payment ID as payment evidence; a separate verified operation binding is required.
      return {
        providerSubscriptionId: updated.id,
        planId: updated.planId,
        currentPeriodStart: updatedPeriod.start,
        currentPeriodEnd: updatedPeriod.end,
        chargePaymentId: null,
      };
    } catch (error) {
      throw new RazorpayUpgradeAdapterError(
        "AMBIGUOUS_PROVIDER_MUTATION",
        error instanceof Error ? error.message : "Provider mutation outcome is ambiguous; reconciliation required",
        true,
      );
    }
  }

  async fetchSubscription(providerSubscriptionId: string): Promise<{
    providerSubscriptionId: string;
    planId: string;
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
  }> {
    const snap = await this.client.fetchSubscription(providerSubscriptionId);
    if (snap.id !== providerSubscriptionId) throw new RazorpayUpgradeAdapterError("PROVIDER_SUBSCRIPTION_ID_MISMATCH", "Provider returned a different subscription identity");
    const period = requirePeriod(snap);
    return {
      providerSubscriptionId: snap.id,
      planId: snap.planId,
      currentPeriodStart: period.start,
      currentPeriodEnd: period.end,
    };
  }
}
