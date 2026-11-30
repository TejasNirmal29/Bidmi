import { assertCommercialPolicyReady, entitlementActivationPolicyBlockers, type CommercialPolicy } from "../domain/commercial-policy.mts";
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
    private readonly enterpriseSelfServiceTestEnabled = false,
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
    const enterpriseCheckoutAllowed = this.policy.enterpriseSelfService.enabled === true ||
      (this.localTestSandbox && this.enterpriseSelfServiceTestEnabled);
    if (input.planCode === "ENTERPRISE" && !enterpriseCheckoutAllowed) {
      throw new CoreCheckoutError(409, "Enterprise subscriptions are available through contact sales only");
    }
    if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 200) {
      throw new CoreCheckoutError(400, "A valid Idempotency-Key header is required");
    }
    if (this.localTestSandbox) {
      const sandboxBlockers = localTestSandboxPolicyBlockers(this.policy);
      if (sandboxBlockers.length) throw new CoreCheckoutError(409, `Local Test Sandbox policy is invalid: ${sandboxBlockers.join("; ")}`);
      const sandboxPlanAllowed =
        (["BASIC", "BUSINESS"].includes(input.planCode) && (input.interval === "MONTH" || (this.annualSandboxTestEnabled && input.interval === "YEAR"))) ||
        (this.enterpriseSelfServiceTestEnabled && input.planCode === "ENTERPRISE" && ["MONTH", "YEAR"].includes(input.interval));
      if (!sandboxPlanAllowed) {
        throw new CoreCheckoutError(
          409,
          this.enterpriseSelfServiceTestEnabled && this.annualSandboxTestEnabled
            ? "This isolated sandbox checkout is limited to approved BASIC, BUSINESS, and ENTERPRISE Monthly/Annual plans"
            : this.enterpriseSelfServiceTestEnabled
              ? "This isolated sandbox checkout is limited to BASIC/BUSINESS Monthly or ENTERPRISE Monthly/Annual"
              : "This isolated sandbox checkout is limited to BASIC or BUSINESS Monthly",
        );
      }
    } else {
      try {
        assertCommercialPolicyReady(this.policy);
      } catch (error) {
        throw new CoreCheckoutError(409, error instanceof Error ? error.message : "Billing policy is not approved");
      }
    }
    const activationBlockers = this.localTestSandbox
      ? (this.policy.entitlementActivation.decisionRef === "LOCAL_TEST_SANDBOX_ENTITLEMENT_ACTIVATION_ONLY" && this.policy.entitlementActivation.enabled === true ? [] : ["sandbox entitlement policy marker is missing"])
      : entitlementActivationPolicyBlockers(this.policy);
    if (!this.entitlementBridgeEnabled) activationBlockers.push("BILLING_ENTITLEMENT_BRIDGE_ENABLED is not true");
    if (activationBlockers.length) {
      throw new CoreCheckoutError(503, `Core checkout is unavailable until entitlement activation is ready: ${activationBlockers.join("; ")}`);
    }
    const sandboxAuthorization = this.localTestSandbox && this.testApprovalRef === LOCAL_TEST_SANDBOX_AUTH_REF;
    if (this.providerMode !== "razorpay_test" || (!sandboxAuthorization && (!this.testModeApproved || !this.testApprovalRef?.trim()))) {
      throw new CoreCheckoutError(503, "Core checkout requires explicitly approved Razorpay test mode");
    }
    if (!await this.manualTestCheckoutEnabled()) {
      throw new CoreCheckoutError(503, "Razorpay Test Mode checkout is disabled for this environment by the Platform Admin");
    }
    if (!this.localTestSandbox && !this.taxInvoicePathReady) {
      throw new CoreCheckoutError(503, "Subscription checkout is unavailable until approved GST collection and invoice issuance are integrated");
    }
    if (!this.publicKeyId) throw new CoreCheckoutError(503, "Razorpay test checkout is not configured");

    const policyPrice = this.policy.prices.find((price) =>
      price.approved && price.approvalRef && price.planCode === input.planCode && price.interval === input.interval,
    );
    if (!policyPrice) throw new CoreCheckoutError(404, "No approved price exists for the selected plan and interval");
    const totalCount = this.policy.subscriptionTerm.cycleCounts[input.interval];
    if (!this.policy.subscriptionTerm.approved || !this.policy.subscriptionTerm.decisionRef || totalCount == null) {
      throw new CoreCheckoutError(409, "An approved recurring cycle count is required for this billing interval");
    }

    const organizationId = input.actor.organizationId;
    const target = await this.repository.resolveCheckoutTarget({
      organizationId,
      planCode: input.planCode,
      interval: input.interval,
      policy: this.policy,
    });
    if (!target) throw new CoreCheckoutError(409, "No current approved plan price or mapped billing customer is available for checkout");
    if (target.razorpayPlanId !== policyPrice.razorpayPlanId) {
      throw new CoreCheckoutError(409, "The current approved plan price does not match the server commercial policy");
    }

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
        commercialPolicy: this.policy,
        localTestSandbox: this.localTestSandbox,
      });
    } catch (error) {
      if (error instanceof CoreCheckoutRepositoryConflictError) throw new CoreCheckoutError(409, error.message);
      throw error;
    }
    if (pending.status !== "PENDING_AUTHORIZATION") {
      throw new CoreCheckoutError(409, "The checkout request is not awaiting provider authorization");
    }

    if (this.externalTestExperimentEnabled) {
      if (!this.externalTestGuard) {
        throw new CoreCheckoutError(503, "External Test Mode source purchase guard is unavailable");
      }
      try {
        await this.externalTestGuard.reserveSourceSubscription({
          organizationId,
          razorpayPlanId: target.razorpayPlanId,
          amountMinor: policyPrice.amountMinor,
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
    // Keep the local subscription and its history on every failure. The provider
    // operation service distinguishes definite rejection from ambiguity and
    // blocks duplicate POSTs until an unresolved operation is reconciled.
    const providerSubscription = await this.provider.createSubscription({
      organizationId,
      razorpayPlanId: target.razorpayPlanId,
      totalCount,
      idempotencyKey: input.idempotencyKey,
    });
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
