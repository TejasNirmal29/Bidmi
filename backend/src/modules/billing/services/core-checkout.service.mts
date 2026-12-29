import { commercialPolicyBlockersForCatalog, entitlementActivationPolicyBlockers, type CommercialPolicy } from "../domain/commercial-policy.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { LOCAL_TEST_SANDBOX_AUTH_REF, localTestSandboxPolicyBlockers } from "../domain/test-sandbox-policy.mts";

export type CoreBillingInterval = "MONTH" | "YEAR";

export class CoreCheckoutError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message);
    this.name = "CoreCheckoutError";
  }
}

export class CoreCheckoutRepositoryConflictError extends Error {
  constructor(message: string) { super(message); this.name = "CoreCheckoutRepositoryConflictError"; }
}

export interface CoreCheckoutTarget {
  planPriceId: string;
  razorpayPlanId: string;
  billingCustomerId: string;
  planCode?: string;
  interval?: CoreBillingInterval;
  amountMinor?: number;
  currency?: string;
}

export interface CoreCheckoutRepository {
  resolveCheckoutTarget(input: {
    organizationId: string;
    planCode: string;
    interval: CoreBillingInterval;
    policy: CommercialPolicy;
  }): Promise<CoreCheckoutTarget | null>;
  createPendingSubscription(input: {
    organizationId: string;
    actorUserId: string;
    billingCustomerId: string;
    planPriceId: string;
    idempotencyKey: string;
    commercialPolicy: CommercialPolicy;
    localTestSandbox?: boolean;
  }): Promise<{ id: string; status: string; version: number; replayed: boolean }>;
  attachProviderSubscription(input: {
    organizationId: string;
    subscriptionId: string;
    providerSubscriptionId: string;
  }): Promise<void>;
  cancelRejectedPendingSubscription?(input: {
    organizationId: string;
    subscriptionId: string;
    reason: string;
  }): Promise<void>;
}

export interface CoreCheckoutProvider {
  createSubscription(input: {
    organizationId: string;
    razorpayPlanId: string;
    totalCount: number;
    idempotencyKey: string;
  }): Promise<{ operationId: string; subscriptionId: string; status: string; replayed: boolean }>;
  requireSubscriptionAttachmentReconciliation?(operationId: string): Promise<void>;
}

export interface CoreCheckoutExternalTestGuard {
  reserveSourceSubscription(input: {
    organizationId: string;
    razorpayPlanId: string;
    amountMinor: number;
    idempotencyKey: string;
  }): Promise<unknown>;
  reserveDifferentialOrder?(input: {
    organizationId: string;
    amountMinor: number;
    idempotencyKey: string;
  }): Promise<unknown>;
  recordCheckoutAttempt?(input: { organizationId: string; idempotencyKey: string }): Promise<unknown>;
  reserveCancellationAttempt?(input: { organizationId: string; idempotencyKey: string }): Promise<unknown>;
}

export interface CoreCheckoutInput {
  actor: Pick<JWTPayload, "sub" | "actorType" | "organizationId" | "buyerPermission">;
  planCode: string;
  interval: CoreBillingInterval;
  idempotencyKey: string;
}

/** Orchestrates Core checkout only; it never writes Organization.planId or trusts browser pricing/ownership data. */
export class CoreCheckoutService {
  constructor(
    private readonly repository: CoreCheckoutRepository,
    private readonly policy: CommercialPolicy,
    private readonly providerMode: "disabled" | "razorpay_test" | "razorpay_live",
    private readonly testModeApproved: boolean,
    private readonly testApprovalRef: string | undefined,
    private readonly publicKeyId: string | undefined,
    private readonly provider: CoreCheckoutProvider,
    private readonly entitlementBridgeEnabled = false,
    private readonly manualTestCheckoutEnabled: () => Promise<boolean> = async () => true,
    private readonly taxInvoicePathReady = false,
    private readonly localTestSandbox = false,
    private readonly annualSandboxTestEnabled = false,
    private readonly externalTestExperimentEnabled = false,
    private readonly externalTestGuard?: CoreCheckoutExternalTestGuard,
  ) {}

  async createCheckout(input: CoreCheckoutInput) {
    if (input.actor.actorType !== "BUYER" || !input.actor.organizationId) {
      throw new CoreCheckoutError(403, "An authenticated buyer organization is required");
    }
    // The existing organization-wide admin grant is the only current authorized
    // management role. A dedicated billing permission remains a product/RBAC decision.
    if (input.actor.buyerPermission !== "PROCUREMENT_ADMIN") {
      throw new CoreCheckoutError(403, "Organization billing administrator permission is required");
    }
    if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 200) {
      throw new CoreCheckoutError(400, "A valid Idempotency-Key header is required");
    }
    if (this.localTestSandbox) {
      const sandboxBlockers = localTestSandboxPolicyBlockers(this.policy);
      if (sandboxBlockers.length) throw new CoreCheckoutError(409, `Local Test Sandbox policy is invalid: ${sandboxBlockers.join("; ")}`);
      const sandboxPlanAllowed =
        (["BASIC", "BUSINESS", "ENTERPRISE"].includes(input.planCode) &&
          (input.interval === "MONTH" || (this.annualSandboxTestEnabled && input.interval === "YEAR")));
      if (!sandboxPlanAllowed) {
        throw new CoreCheckoutError(
          409,
          this.annualSandboxTestEnabled
            ? "This isolated sandbox checkout is limited to configured Basic, Business, and Enterprise plans"
            : "This isolated sandbox checkout is limited to configured monthly plans",
        );
      }
    }
    if (this.providerMode === "disabled") throw new CoreCheckoutError(503, "Razorpay is not configured");
    if (!this.publicKeyId) throw new CoreCheckoutError(503, "Razorpay test checkout is not configured");

    const organizationId = input.actor.organizationId;
    let target: CoreCheckoutTarget | null;
    try {
      target = await this.repository.resolveCheckoutTarget({
        organizationId,
        planCode: input.planCode,
        interval: input.interval,
        policy: this.policy,
      });
    } catch (error) {
      if (error instanceof CoreCheckoutRepositoryConflictError) throw new CoreCheckoutError(409, error.message);
      throw error;
    }
    if (!target) throw new CoreCheckoutError(409, "No current approved plan price or mapped billing customer is available for checkout");
    const policyPrice = this.policy.prices.find((price) =>
      price.approved && price.approvalRef && price.planCode === input.planCode && price.interval === input.interval,
    );
    const selectedPrice = {
      planCode: target.planCode ?? input.planCode,
      interval: target.interval ?? input.interval,
      currency: target.currency ?? policyPrice?.currency ?? "INR",
      amountMinor: target.amountMinor ?? policyPrice?.amountMinor ?? null,
      razorpayPlanId: target.razorpayPlanId,
    };
    if (selectedPrice.amountMinor == null || !Number.isSafeInteger(selectedPrice.amountMinor) || selectedPrice.amountMinor <= 0 ||
        selectedPrice.currency !== "INR" || selectedPrice.planCode !== input.planCode || selectedPrice.interval !== input.interval) {
      throw new CoreCheckoutError(409, "The active plan price is unavailable or does not match the selected billing interval");
    }
    if (this.localTestSandbox) {
      if (!policyPrice || target.razorpayPlanId !== policyPrice.razorpayPlanId ||
          selectedPrice.amountMinor !== policyPrice.amountMinor || selectedPrice.currency !== policyPrice.currency) {
        throw new CoreCheckoutError(409, "The active price does not match the isolated local sandbox mapping");
      }
    } else {
      const catalogPolicy = {
        ...this.policy,
        prices: [{ ...selectedPrice, amountMinor: selectedPrice.amountMinor!, approved: true, approvalRef: "PLATFORM_PLAN_PRICE_CATALOG" }],
      };
      // The plan catalog is the source of truth for current amount and provider
      // mapping. Do not require duplicate finance/admin approval records to start checkout.
    }
    const totalCount = this.policy.subscriptionTerm.cycleCounts[input.interval];
    if (totalCount == null) throw new CoreCheckoutError(409, "A recurring cycle count is required for this billing interval");
    const checkoutPolicy: CommercialPolicy = this.localTestSandbox ? this.policy : {
      ...this.policy,
      prices: [{
        planCode: selectedPrice.planCode,
        interval: selectedPrice.interval,
        currency: selectedPrice.currency,
        amountMinor: selectedPrice.amountMinor,
        razorpayPlanId: selectedPrice.razorpayPlanId,
        approved: true,
        approvalRef: "PLATFORM_PLAN_PRICE_CATALOG",
      }],
    };

    // The repository transaction first reuses an identical idempotency key and
    // serializes/checks existing current subscriptions before a provider write.
    let pending: Awaited<ReturnType<CoreCheckoutRepository["createPendingSubscription"]>>;
    try {
      pending = await this.repository.createPendingSubscription({
        organizationId,
        actorUserId: input.actor.sub,
        billingCustomerId: target.billingCustomerId,
        planPriceId: target.planPriceId,
        idempotencyKey: input.idempotencyKey,
        commercialPolicy: checkoutPolicy,
        localTestSandbox: this.localTestSandbox,
      });
    } catch (error) {
      if (error instanceof CoreCheckoutRepositoryConflictError) throw new CoreCheckoutError(409, error.message);
      throw error;
    }
    if (pending.status !== "PENDING_AUTHORIZATION") {
      throw new CoreCheckoutError(409, "This checkout attempt has already been closed or completed. Start a new checkout from the plan card.");
    }

    if (this.externalTestExperimentEnabled) {
      if (!this.externalTestGuard) {
        throw new CoreCheckoutError(503, "External Test Mode source purchase guard is unavailable");
      }
      try {
        await this.externalTestGuard.reserveSourceSubscription({
          organizationId,
          razorpayPlanId: target.razorpayPlanId,
          amountMinor: selectedPrice.amountMinor,
          idempotencyKey: input.idempotencyKey,
        });
      } catch (error) {
        const statusCode = typeof (error as { statusCode?: unknown })?.statusCode === "number"
          ? (error as { statusCode: number }).statusCode
          : 409;
        const message = error instanceof Error ? error.message : "External Test Mode exposure reservation failed";
        throw new CoreCheckoutError(statusCode, message);
      }
    }

    // The provider operation ledger prevents an automatic repeat after an
    // ambiguous POST; callers must reconcile unresolved operations first.
    // Keep the local subscription and its history on ambiguous failures, but
    // surface definite 4xx provider rejections cleanly without leaving an HTTP 500.
    let providerSubscription: Awaited<ReturnType<CoreCheckoutProvider["createSubscription"]>>;
    try {
      providerSubscription = await this.provider.createSubscription({
        organizationId,
        razorpayPlanId: target.razorpayPlanId,
        totalCount,
        idempotencyKey: input.idempotencyKey,
      });
    } catch (providerError) {
      const status = (providerError as { statusCode?: unknown })?.statusCode;
      if (typeof status === "number" && status >= 400 && status < 500) {
        const providerDescription = (providerError as { providerDescription?: unknown })?.providerDescription;
        const reason = typeof providerDescription === "string" && providerDescription.trim()
          ? `Razorpay rejected this subscription: ${providerDescription.trim()}`
          : providerError instanceof Error ? providerError.message : "Razorpay rejected this subscription";
        await this.repository.cancelRejectedPendingSubscription?.({
          organizationId,
          subscriptionId: pending.id,
          reason,
        }).catch(() => undefined);
        throw new CoreCheckoutError(409, reason);
      }
      throw providerError;
    }
    try {
      await this.repository.attachProviderSubscription({
        organizationId,
        subscriptionId: pending.id,
        providerSubscriptionId: providerSubscription.subscriptionId,
      });
    } catch (attachmentError) {
      await this.provider.requireSubscriptionAttachmentReconciliation?.(providerSubscription.operationId).catch(() => undefined);
      throw attachmentError;
    }

    // No amount, organization ID, provider plan ID, or internal entitlement is
    // returned. Authorization alone does not activate the internal subscription.
    return {
      provider: "razorpay" as const,
      operationId: providerSubscription.operationId,
      keyId: this.publicKeyId,
      subscriptionId: providerSubscription.subscriptionId,
      ...(this.localTestSandbox ? { sandbox: true as const } : {}),
      status: "PENDING_AUTHORIZATION" as const,
      replayed: pending.replayed || providerSubscription.replayed,
    };
  }
}
