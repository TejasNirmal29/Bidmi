import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { pool, prismaUnscoped } from "@/lib/prisma.mts";
import HttpResponse from "@/utils/response.mts";
import { readCommercialPolicy } from "../domain/commercial-policy-runtime.mts";
import { classifyCustomerPlanChange, customerPlanChangeBlocker } from "../domain/customer-plan-change-policy.mts";
import { PrismaBillingRepository } from "../repositories/billing.repository.mts";
import { CoreCheckoutError, CoreCheckoutService } from "../services/core-checkout.service.mts";
import { PostgresBillingProviderOperationStore } from "../providers/razorpay/provider-operation-store.mts";
import { isRazorpayTestMode, readRazorpayConfig } from "../providers/razorpay/config.mts";
import { createConfiguredRazorpayProvider, localBillingFakeProviderEnabled } from "../providers/razorpay/local-fake-provider-runtime.mts";
import { RazorpaySubscriptionOperationService } from "../providers/razorpay/provider-operation-service.mts";
import { PostgresCheckoutVerificationRepository } from "../repositories/checkout-verification.repository.mts";
import { CheckoutVerificationError, CheckoutVerificationService, RazorpayApiPaymentReconciliationService } from "../services/checkout-verification.service.mts";
import { CustomerBillingService } from "../services/customer-billing.service.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";
import { PENDING_COMMERCIAL_POLICY } from "../domain/commercial-policy.mts";
import { planChangePreview } from "../domain/plan-change-planner.mts";
import { PostgresSubscriptionCancellationRepository } from "../repositories/subscription-cancellation.repository.mts";
import { SubscriptionCancellationError, SubscriptionCancellationService } from "../services/subscription-cancellation.service.mts";
import { entitlementActivationPolicyBlockers } from "../domain/commercial-policy.mts";
import { EntitlementActivationBridgeService } from "../services/entitlement-activation-bridge.service.mts";
import { PostgresEntitlementActivationRepository } from "../repositories/entitlement-activation.repository.mts";
import { PlanChangeRequestError, PlanChangeRequestService } from "../services/plan-change-request.mts";
import { PlanChangeExecutionError, PlanChangeExecutionService, isPlanChangeExecutionEnabled } from "../services/plan-change-execution.service.mts";
import { AnnualPlanRequestError, AnnualPlanRequestService } from "../services/annual-plan-request.service.mts";
import type { PlanChangePreviewDtoType } from "./billing.dto.mts";
import type { CoreCheckoutDtoType } from "./checkout.dto.mts";
import type { AbandonCheckoutDtoType, BillingPaginationQueryType, CheckoutVerificationDtoType } from "./billing.dto.mts";
import type { TrialEnrollmentDtoType } from "./trial-enrollment.dto.mts";
import { TrialEnrollmentError, TrialEnrollmentService } from "../services/trial-enrollment.service.mts";
import { PostgresTrialEnrollmentRepository } from "../repositories/trial-enrollment.repository.mts";
import { readTestCheckoutControl } from "../platform/test-checkout-control.mts";
import { PostgresBillingInvoiceIssuanceRepository } from "../repositories/billing-invoice-issuance.repository.mts";
import { PrivateInvoiceDocumentStore } from "../services/private-invoice-document-store.mts";
import { sha256InvoiceDocument } from "../services/billing-invoice-issuance.service.mts";
import { readBillingInvoiceRuntimeConfiguration } from "../services/billing-invoice-runtime.mts";
import { isLocalTestAnnualCheckoutEnabled, isLocalTestSandbox } from "../domain/test-sandbox-policy.mts";
import { getAutomaticUpgradeAvailability } from "../services/automatic-upgrade-preparation.mts";
import { BuyerUpgradeDemonstrationService, BuyerUpgradePreparationError, isUpgradeDemonstrationApiEnabled } from "../services/buyer-upgrade-demonstration.service.mts";
import { createBuyerRazorpayTestUpgradeProvider, createRazorpayAdapterMockProvider, createRazorpayReplacementUpgradeCoordinator, isRazorpayAdapterMockExecutionConfigured, isRazorpayReplacementUpgradeEnabled } from "../providers/razorpay/razorpay-replacement-upgrade-runtime.mts";
import { isBuyerRazorpayTestUpgradeEnabled } from "../providers/razorpay/buyer-test-upgrade-policy.mts";
import { RazorpayProviderError } from "../providers/razorpay/razorpay-provider.mts";
import { verifyCheckoutSignature } from "../providers/razorpay/signatures.mts";
import { PostgresUpgradeCreditReservationAdapter, PostgresUpgradeEntitlementActivationAdapter, PostgresUpgradeInvoiceAdapter } from "../repositories/upgrade-financial-execution.repository.mts";
import { UpgradeReconciliationWorker } from "../services/upgrade-reconciliation.worker.mts";
import { isSyntheticUpgradeExecutionConfigured, SyntheticUpgradeError, SyntheticUpgradeVerticalSliceService } from "../services/synthetic-upgrade-vertical-slice.service.mts";
import { createExternalTestRazorpayUpgradeProvider, DurableExternalTestExposureGuard, evaluateExternalTestExperimentGates } from "../services/razorpay-external-test-upgrade.service.mts";
import { RazorpayAdapterMockUpgradeService } from "../services/razorpay-adapter-mock-upgrade.service.mts";

function syntheticUpgradeService() {
  return new SyntheticUpgradeVerticalSliceService(pool, isSyntheticUpgradeExecutionConfigured());
}

function razorpayAdapterMockUpgradeService() {
  const externalProvider = createExternalTestRazorpayUpgradeProvider(process.env);
  if (externalProvider) {
    return new RazorpayAdapterMockUpgradeService(
      pool,
      externalProvider,
      true,
      new DurableExternalTestExposureGuard(pool, process.env),
      "RAZORPAY_TEST_MODE",
    );
  }
  const buyerTestProvider = createBuyerRazorpayTestUpgradeProvider(process.env);
  if (buyerTestProvider) {
    return new RazorpayAdapterMockUpgradeService(pool, buyerTestProvider, true, undefined, "RAZORPAY_TEST_MODE");
  }
  const enabled = isRazorpayAdapterMockExecutionConfigured(process.env);
  if (!enabled) throw new AppError("Razorpay adapter mock execution is disabled", 404);
  return new RazorpayAdapterMockUpgradeService(pool, createRazorpayAdapterMockProvider(process.env), true);
}

function configuredPolicy() {
  try { return readCommercialPolicy(process.env); } catch { return PENDING_COMMERCIAL_POLICY; }
}

function manualCheckoutEnabled() {
  // Isolated deterministic provider runs have their own explicit local-only
  // gate. This never satisfies the Platform Admin's external Test Mode check.
  if (localBillingFakeProviderEnabled(process.env) || isLocalTestSandbox(process.env)) return async () => true;
  return async () => (await readTestCheckoutControl(pool)).enabled;
}

function cancellationService() {
  const env = process.env;
  const providerConfig = readRazorpayConfig(env);
  const provider = providerConfig.enabled ? createConfiguredRazorpayProvider(providerConfig, env) : null;
  const providerOperations = provider
    ? new RazorpaySubscriptionOperationService(new PostgresBillingProviderOperationStore(pool), provider, providerConfig.mode)
    : null;
  const operations = provider && providerOperations
    ? {
        cancelSubscription: (input: Parameters<RazorpaySubscriptionOperationService["cancelSubscription"]>[0]) => providerOperations.cancelSubscription(input),
        fetchSubscription: (subscriptionId: string) => provider.fetchSubscription(subscriptionId),
      }
    : { cancelSubscription: async () => { throw new SubscriptionCancellationError(503, "Razorpay test provider is not configured"); } };
  return new SubscriptionCancellationService(new PostgresSubscriptionCancellationRepository(pool), operations, configuredPolicy(), providerConfig.enabled);
}

function planChangeExecutionService() {
  const env = process.env;
  const providerConfig = readRazorpayConfig(env);
  const provider = providerConfig.enabled
    ? createConfiguredRazorpayProvider(providerConfig, env)
    : undefined;
  return new PlanChangeExecutionService(provider, providerConfig.keySecret || undefined);
}

function checkoutService(localTestSandbox = false) {
  const env = process.env;
  const policy = configuredPolicy();
  const providerConfig = readRazorpayConfig(env);
  const operations = providerConfig.enabled
    ? new RazorpaySubscriptionOperationService(
      new PostgresBillingProviderOperationStore(pool),
      createConfiguredRazorpayProvider(providerConfig, env),
      providerConfig.mode,
    )
    : null;

  return new CoreCheckoutService(
    new PrismaBillingRepository(),
    policy,
    providerConfig.mode,
    env.BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED === "true"
      && env.BILLING_RAZORPAY_TEST_APPROVED === "true"
      && Boolean(env.BILLING_RAZORPAY_TEST_APPROVAL_REF?.trim()),
    env.BILLING_RAZORPAY_TEST_APPROVAL_REF,
    providerConfig.keyId,
    {
      createSubscription: async (input) => {
        if (!operations) throw new CoreCheckoutError(503, "Razorpay test credentials are not configured");
        return operations.createSubscription(input);
      },
      requireSubscriptionAttachmentReconciliation: async (operationId) => {
        if (!operations) throw new CoreCheckoutError(503, "Razorpay provider operation is unavailable");
        return operations.requireSubscriptionAttachmentReconciliation(operationId);
      },
    },
    env.BILLING_ENTITLEMENT_BRIDGE_ENABLED === "true" && entitlementActivationPolicyBlockers(policy).length === 0,
    manualCheckoutEnabled(),
    readBillingInvoiceRuntimeConfiguration(env).enabled,
    localTestSandbox,
    isLocalTestAnnualCheckoutEnabled(env),
    env.BIDMI_RAZORPAY_EXTERNAL_TEST_EXPERIMENT_ENABLED === "true",
    env.BIDMI_RAZORPAY_EXTERNAL_TEST_EXPERIMENT_ENABLED === "true"
      ? new DurableExternalTestExposureGuard(pool, env)
      : undefined,
  );
}

function stripCustomerCatalogProviderIds<T extends { plans: Array<{ prices: Array<Record<string, unknown>> }> }>(catalog: T): T {
  return {
    ...catalog,
    plans: catalog.plans.map((plan) => ({
      ...plan,
      prices: plan.prices.map(({ razorpayPlanId: _providerPlanId, ...price }) => price),
    })),
  };
}

export const billingController = {
  getSyntheticUpgradeAvailability: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const result = await syntheticUpgradeService().availability({ organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub });
    HttpResponse.ok(res, result, result.enabled ? "Synthetic-only upgrade capability" : "Synthetic upgrade execution disabled");
  },
  createRazorpayAdapterMockUpgradeQuote: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    try {
      const result = await razorpayAdapterMockUpgradeService().createQuote(
        { organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub },
        { ...(req.body as { destinationPlanCode: "BUSINESS" | "ENTERPRISE"; destinationInterval?: "MONTH" | "YEAR" }), idempotencyKey: req.get("Idempotency-Key") ?? "" },
      );
      HttpResponse.created(res, result, "Razorpay adapter mock quote created");
    } catch (error) {
      if (error instanceof SyntheticUpgradeError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  consentRazorpayAdapterMockUpgrade: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    try {
      const result = await razorpayAdapterMockUpgradeService().consent(
        { organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub },
        { ...(req.body as { quoteId: string; quoteFingerprint: string }), idempotencyKey: req.get("Idempotency-Key") ?? "" },
      );
      HttpResponse.created(res, result, "Immutable Razorpay adapter mock consent recorded");
    } catch (error) {
      if (error instanceof SyntheticUpgradeError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  beginRazorpayAdapterMockUpgrade: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    try {
      const result = await razorpayAdapterMockUpgradeService().begin(
        { organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub },
        { ...(req.body as { quoteId: string; quoteFingerprint: string }), idempotencyKey: req.get("Idempotency-Key") ?? "" },
      );
      HttpResponse.ok(res, result, "Razorpay adapter mock replacement operation started");
    } catch (error) {
      if (error instanceof SyntheticUpgradeError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  abandonRazorpayAdapterMockUpgrade: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const { operationId } = (req.parsedParams ?? req.params) as { operationId: string };
    try {
      const result = await razorpayAdapterMockUpgradeService().abandonUnauthorisedCheckout(
        { organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub }, operationId,
      );
      HttpResponse.ok(res, result, "Unauthorised upgrade checkout cancelled; the current subscription is unchanged");
    } catch (error) {
      if (error instanceof SyntheticUpgradeError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  completeRazorpayAdapterMockAuthorization: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const { operationId } = (req.parsedParams ?? req.params) as { operationId: string };
    const body = req.body as { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string };
    try {
      const result = await razorpayAdapterMockUpgradeService().completeAuthorization(
        { organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub }, operationId,
        { paymentId: body.razorpay_payment_id, subscriptionId: body.razorpay_subscription_id, signature: body.razorpay_signature },
      );
      HttpResponse.ok(res, result, "Replacement mandate authorization verified");
    } catch (error) {
      if (error instanceof SyntheticUpgradeError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  completeRazorpayAdapterMockPayment: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const { operationId } = (req.parsedParams ?? req.params) as { operationId: string };
    const body = req.body as { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
    try {
      const result = await razorpayAdapterMockUpgradeService().completePayment(
        { organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub }, operationId,
        { orderId: body.razorpay_order_id, paymentId: body.razorpay_payment_id, signature: body.razorpay_signature },
      );
      HttpResponse.ok(res, result, "Captured differential payment verified and upgrade resumed");
    } catch (error) {
      if (error instanceof SyntheticUpgradeError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  getLatestRazorpayAdapterMockUpgradeOperation: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    try {
      const result = await razorpayAdapterMockUpgradeService().getLatestOperation(
        { organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub },
      );
      HttpResponse.ok(res, result, "Latest Razorpay adapter mock upgrade state");
    } catch (error) {
      if (error instanceof SyntheticUpgradeError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  getRazorpayAdapterMockUpgradeOperation: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const { operationId } = (req.parsedParams ?? req.params) as { operationId: string };
    try {
      const result = await razorpayAdapterMockUpgradeService().status(
        { organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub }, operationId,
      );
      HttpResponse.ok(res, result, "Razorpay adapter mock upgrade state");
    } catch (error) {
      if (error instanceof SyntheticUpgradeError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  reconcileRazorpayAdapterMockUpgrade: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const { operationId } = (req.parsedParams ?? req.params) as { operationId: string };
    try {
      const result = await razorpayAdapterMockUpgradeService().reconcile(
        { organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub }, operationId,
      );
      HttpResponse.ok(res, result, "Razorpay adapter mock operation reconciled without ambiguous mutation redispatch");
    } catch (error) {
      if (error instanceof SyntheticUpgradeError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  createSyntheticUpgradeQuote: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    try {
      const result = await syntheticUpgradeService().createQuote(
        { organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub },
          { idempotencyKey: req.get("Idempotency-Key") ?? "", destinationPlanCode: (req.body as { destinationPlanCode: "BUSINESS" | "ENTERPRISE" }).destinationPlanCode },
      );
      HttpResponse.created(res, result, "Synthetic-only execution quote created; no external payment action is possible");
    } catch (error) {
      if (error instanceof SyntheticUpgradeError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  consentSyntheticUpgrade: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    try {
      const result = await syntheticUpgradeService().consent(
        { organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub },
        { ...(req.body as { quoteId: string; quoteFingerprint: string; consentVersion: string }), idempotencyKey: req.get("Idempotency-Key") ?? "" },
      );
      HttpResponse.created(res, result, "Immutable synthetic-only consent recorded");
    } catch (error) {
      if (error instanceof SyntheticUpgradeError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  executeSyntheticUpgrade: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    try {
      const result = await syntheticUpgradeService().execute(
        { organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub },
        { ...(req.body as { quoteId: string; quoteFingerprint: string }), idempotencyKey: req.get("Idempotency-Key") ?? "" },
      );
      HttpResponse.ok(res, result, "Synthetic replacement upgrade completed; no external provider was contacted");
    } catch (error) {
      if (error instanceof SyntheticUpgradeError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  getSyntheticUpgradeOperation: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const { operationId } = (req.parsedParams ?? req.params) as { operationId: string };
    try {
      const result = await syntheticUpgradeService().status(
        { organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub }, operationId,
      );
      HttpResponse.ok(res, result, "Tenant-scoped synthetic upgrade status");
    } catch (error) {
      if (error instanceof SyntheticUpgradeError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  getLatestSyntheticUpgradeOperation: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    try {
      const result = await syntheticUpgradeService().latest(
        { organizationId: requireOrganizationId(actor.organizationId), userId: actor.sub },
      );
      HttpResponse.ok(res, result, "Latest tenant-scoped synthetic upgrade status");
    } catch (error) {
      if (error instanceof SyntheticUpgradeError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  getAutomaticUpgradeAvailability: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    // Read-only, tenant-authenticated capability status; no provider, payment,
    // invoice, quote, or entitlement service is invoked here.
    requireOrganizationId(actor.organizationId);
    let razorpayMockUpgradeAvailable = false;
    // This is read-only, tenant-scoped eligibility based on current subscription,
    // catalog and captured-payment evidence. The provider is contacted only
    // after the buyer explicitly requests an upgrade quote or authorizes it.
    const executionClass = isBuyerRazorpayTestUpgradeEnabled(process.env) || evaluateExternalTestExperimentGates(process.env).enabled
      ? "RAZORPAY_TEST_MODE" : "RAZORPAY_ADAPTER_MOCK";
    if (actor.actorType === "BUYER" && actor.buyerPermission === "PROCUREMENT_ADMIN" &&
        (isBuyerRazorpayTestUpgradeEnabled(process.env) || evaluateExternalTestExperimentGates(process.env).enabled || isRazorpayAdapterMockExecutionConfigured(process.env))) {
      try {
        const availability = await new SyntheticUpgradeVerticalSliceService(pool, true, executionClass).availability({
          organizationId: requireOrganizationId(actor.organizationId),
          userId: actor.sub,
        });
        razorpayMockUpgradeAvailable = availability.supported;
      } catch {
        razorpayMockUpgradeAvailable = false;
      }
    }
    HttpResponse.ok(res, {
      ...getAutomaticUpgradeAvailability(),
      demonstrationPreparationAvailable: isUpgradeDemonstrationApiEnabled(),
      razorpayMockUpgradeAvailable,
      upgradeExecutionClass: razorpayMockUpgradeAvailable ? executionClass : null,
    }, "Automatic upgrade availability");
  },
  executeRazorpayReplacementUpgrade: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    if (!isRazorpayReplacementUpgradeEnabled()) {
      throw new AppError("Razorpay replacement upgrade execution is disabled", 404);
    }
    // The shared strict execution DTO calls this `quoteFingerprint`; pass that
    // exact validated field to the persisted-quote comparison.
    const body = req.body as { quoteId: string; quoteFingerprint: string };
    const coordinator = createRazorpayReplacementUpgradeCoordinator({
      pool,
      creditPort: new PostgresUpgradeCreditReservationAdapter(pool),
      entitlementPort: new PostgresUpgradeEntitlementActivationAdapter(pool, true),
      invoicePort: new PostgresUpgradeInvoiceAdapter(pool, true),
    });
    const result = await coordinator.executeFromPersistedQuote({
      organizationId,
      actorUserId: actor.sub,
      quoteId: body.quoteId,
      idempotencyKey: req.get("Idempotency-Key") ?? randomUUID(),
      expectedQuoteFingerprint: body.quoteFingerprint,
    });
    HttpResponse.ok(res, result, "Razorpay replacement upgrade executed");
  },
  reconcileRazorpayReplacementUpgrade: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const { operationId } = (req.parsedParams ?? req.params) as { operationId: string };
    if (!isRazorpayReplacementUpgradeEnabled()) {
      throw new AppError("Razorpay replacement upgrade reconciliation is disabled", 404);
    }
    const provider = createConfiguredRazorpayProvider(readRazorpayConfig(process.env), process.env);
    const worker = new UpgradeReconciliationWorker(
      pool,
      {
        async fetchSubscription(id) {
          const snap = await provider.fetchSubscription(id);
          return { providerSubscriptionId: id, planId: snap.planId ?? "", status: snap.status };
        },
      },
      true,
    );
    const result = await worker.reconcileSingleOperation(organizationId, operationId);
    HttpResponse.ok(res, result, "Read-only Razorpay subscription state inspected; operation was not finalized");
  },
  createBuyerUpgradeDemoQuote: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    try {
      const result = await new BuyerUpgradeDemonstrationService(pool, isUpgradeDemonstrationApiEnabled()).createQuote(
        { organizationId, userId: actor.sub },
        { destinationPlanCode: (req.body as PlanChangePreviewDtoType).planCode, interval: (req.body as PlanChangePreviewDtoType).interval,
          idempotencyKey: req.get("Idempotency-Key") ?? "" },
      );
      HttpResponse.ok(res, result, "Demonstration-only upgrade preview; no authorization or payment action is available");
    } catch (error) {
      if (error instanceof BuyerUpgradePreparationError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  recordBuyerUpgradeDemoConsent: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const body = req.body as { quoteId: string; fingerprint: string; acknowledgmentVersion: string };
    try {
      const result = await new BuyerUpgradeDemonstrationService(pool, isUpgradeDemonstrationApiEnabled()).recordDemonstrationConsent(
        { organizationId, userId: actor.sub }, { ...body, idempotencyKey: req.get("Idempotency-Key") ?? "" },
      );
      HttpResponse.created(res, result, "Demonstration acknowledgment recorded; no payment, provider, invoice, or entitlement action occurred");
    } catch (error) {
      if (error instanceof BuyerUpgradePreparationError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  getBuyerUpgradeDemoOperation: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const { operationId } = (req.parsedParams ?? req.params) as { operationId: string };
    try {
      const result = await new BuyerUpgradeDemonstrationService(pool, isUpgradeDemonstrationApiEnabled()).getOperationStatus(
        { organizationId, userId: actor.sub }, operationId,
      );
      HttpResponse.ok(res, result, "Read-only demonstration operation status");
    } catch (error) {
      if (error instanceof BuyerUpgradePreparationError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  getLatestBuyerUpgradeDemoOperation: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    try {
      const result = await new BuyerUpgradeDemonstrationService(pool, isUpgradeDemonstrationApiEnabled()).getLatestOperationStatus(
        { organizationId, userId: actor.sub },
      );
      HttpResponse.ok(res, result, "Read-only latest demonstration operation status");
    } catch (error) {
      if (error instanceof BuyerUpgradePreparationError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  listPublicPlans: async (_req: Request, res: Response) => {
    const sandbox = isLocalTestSandbox(process.env);
    const result = await new CustomerBillingService(undefined, process.env, manualCheckoutEnabled(), readBillingInvoiceRuntimeConfiguration(process.env).enabled, sandbox).listPublicPlans();
    res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    HttpResponse.ok(res, stripCustomerCatalogProviderIds(result), "Public BID MI plan catalog");
  },
  listPlans: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const sandbox = isLocalTestSandbox(process.env);
    const result = await new CustomerBillingService(undefined, process.env, manualCheckoutEnabled(), readBillingInvoiceRuntimeConfiguration(process.env).enabled, sandbox).listPlans(requireOrganizationId(actor.organizationId));
    HttpResponse.ok(res, stripCustomerCatalogProviderIds(result), "Available BID MI plans");
  },
  getSubscription: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const result = await new CustomerBillingService().getSubscription(
      requireOrganizationId(actor.organizationId),
      (req.parsedQuery ?? { limit: 20, offset: 0 }) as BillingPaginationQueryType,
    );
    if (!result) throw new AppError("Organization subscription context was not found", 404);
    HttpResponse.ok(res, result, "Core subscription details");
  },
  getCheckoutOperation: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const operationId = (req.parsedParams as { operationId: string }).operationId;
    const result = await new CustomerBillingService().getCheckoutOperation(requireOrganizationId(actor.organizationId), operationId);
    if (!result) throw new AppError("Checkout operation was not found", 404);
    HttpResponse.ok(res, result, "Checkout operation status");
  },
  verifyCheckout: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    try {
      const env = process.env;
      const sandbox = isLocalTestSandbox(env);
      if (!isRazorpayTestMode(env) || (!sandbox && (env.BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED !== "true" ||
        env.BILLING_RAZORPAY_TEST_APPROVED !== "true" || !env.BILLING_RAZORPAY_TEST_APPROVAL_REF?.trim()))) {
        throw new CheckoutVerificationError(503, "Checkout verification is unavailable until Razorpay test mode is approved");
      }
      const providerConfig = readRazorpayConfig(env);
      if (!providerConfig.enabled || !providerConfig.keySecret) {
        throw new CheckoutVerificationError(503, "Razorpay test provider is not configured");
      }
      const policy = readCommercialPolicy(env);
      const invoiceIntegrationEnabled = sandbox ? false : readBillingInvoiceRuntimeConfiguration(env).enabled;
      const activationBridge = new EntitlementActivationBridgeService(
        new PostgresEntitlementActivationRepository(pool),
        policy,
        env.BILLING_ENTITLEMENT_BRIDGE_ENABLED === "true" && entitlementActivationPolicyBlockers(policy).length === 0,
      );
      const data = req.body as CheckoutVerificationDtoType;
      const service = new CheckoutVerificationService(
        new PostgresCheckoutVerificationRepository(),
        createConfiguredRazorpayProvider(providerConfig, env),
        providerConfig.keySecret,
        policy,
        activationBridge,
        invoiceIntegrationEnabled,
        true,
      );
      const result = await service.verify({
        organizationId: requireOrganizationId(actor.organizationId),
        actorUserId: actor.sub,
        paymentId: data.razorpay_payment_id,
        subscriptionId: data.razorpay_subscription_id,
        signature: data.razorpay_signature,
      });
      HttpResponse.ok(res, result, "Checkout verification completed");
    } catch (error) {
      if (error instanceof CheckoutVerificationError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  reconcileSubscription: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const env = process.env;
    const providerConfig = readRazorpayConfig(env);
    if (!providerConfig.enabled || !providerConfig.keySecret) {
      throw new AppError("Razorpay test provider is not configured", 503);
    }
    const policy = readCommercialPolicy(env);
    if (!isLocalTestSandbox(env)) throw new AppError("Provider reconciliation is available only in the isolated local Test Sandbox", 403);
    const providerSubscriptionId = req.body?.providerSubscriptionId ?? req.query?.providerSubscriptionId;
    const paymentId = req.body?.razorpayPaymentId;
    if (typeof providerSubscriptionId !== "string" || !/^sub_[A-Za-z0-9]+$/.test(providerSubscriptionId) ||
        typeof paymentId !== "string" || !/^pay_[A-Za-z0-9]+$/.test(paymentId)) {
      throw new AppError("Exact providerSubscriptionId and razorpayPaymentId are required for reconciliation", 400);
    }
    const repo = new PostgresCheckoutVerificationRepository();
    const target = await repo.findTarget(organizationId, providerSubscriptionId);
    if (!target) throw new AppError("Existing subscription was not found for this organization", 404);
    const provider = createConfiguredRazorpayProvider(providerConfig, env);
    const reconciliation = new RazorpayApiPaymentReconciliationService(
      repo,
      provider,
      readCommercialPolicy(env),
      true,
    );
    let result;
    try {
      result = await reconciliation.reconcile({ organizationId, actorUserId: actor.sub, subscriptionId: providerSubscriptionId, paymentId });
    } catch (error) {
      if (error instanceof CheckoutVerificationError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
    const activationBridge = new EntitlementActivationBridgeService(
      new PostgresEntitlementActivationRepository(pool),
      readCommercialPolicy(env),
      env.BILLING_ENTITLEMENT_BRIDGE_ENABLED === "true" && entitlementActivationPolicyBlockers(readCommercialPolicy(env)).length === 0,
    );
    if (result.status === "ACTIVE" && result.paymentStatus === "SUCCEEDED") {
      try {
        await activationBridge.activate({
          organizationId,
          subscriptionId: target.id,
          paymentTransactionId: result.paymentTransactionId,
          actorUserId: actor.sub,
          expectedCurrentPlanId: target.currentPlanId,
          idempotencyKey: `reconciliation:${providerSubscriptionId}:${result.paymentTransactionId}`,
          reason: "Entitlement activation after independently verified provider reconciliation",
          source: "VERIFIED_CHECKOUT",
          approvalRef: readCommercialPolicy(env).entitlementActivation.decisionRef ?? "",
        });
      } catch (error) {
        throw new AppError(error instanceof Error ? error.message : "Verified entitlement activation needs retry", 503);
      }
    }
    return HttpResponse.ok(res, { reconciled: result.paymentStatus === "SUCCEEDED", ...result }, "Subscription reconciliation checked against Razorpay");
  },
  listPayments: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const result = await new CustomerBillingService().listPayments(
      requireOrganizationId(actor.organizationId),
      (req.parsedQuery ?? { limit: 20, offset: 0 }) as BillingPaginationQueryType,
    );
    HttpResponse.ok(res, result, "Core billing payment history");
  },
  listInvoices: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const result = await new CustomerBillingService().listInvoices(
      requireOrganizationId(actor.organizationId),
      (req.parsedQuery ?? { limit: 20, offset: 0 }) as BillingPaginationQueryType,
    );
    HttpResponse.ok(res, result, "Organization-scoped billing invoice history");
  },
  getProviderBillingHistory: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const idsResult = await pool.query<{ providerId: string }>(`
      SELECT DISTINCT provider_id AS "providerId" FROM (
        SELECT s."razorpaySubscriptionId" AS provider_id
        FROM organization_subscriptions s WHERE s."organizationId"=$1
        UNION ALL
        SELECT bpo."providerObjectId" AS provider_id
        FROM billing_provider_operations bpo WHERE bpo."organizationId"=$1 AND bpo.product='BIDMI_CORE'
        UNION ALL
        SELECT bpo."targetProviderObjectId" AS provider_id
        FROM billing_provider_operations bpo WHERE bpo."organizationId"=$1 AND bpo.product='BIDMI_CORE'
        UNION ALL
        SELECT pt."providerPayload"->>'subscription_id' AS provider_id
        FROM payment_transactions pt WHERE pt."organizationId"=$1
        UNION ALL
        SELECT op."replacementSubscriptionId" AS provider_id
        FROM billing_upgrade_synthetic_operations op WHERE op."organizationId"=$1
      ) ids
      WHERE provider_id ~ '^sub_[A-Za-z0-9]+$'
      ORDER BY provider_id
    `, [organizationId]);
    const subscriptionIds = idsResult.rows.map((row) => row.providerId);
    const config = readRazorpayConfig(process.env);
    if (!config.enabled) {
      HttpResponse.ok(res, { available: false, partial: false, subscriptions: [], invoices: [] }, "Razorpay billing history is unavailable");
      return;
    }
    const provider = createConfiguredRazorpayProvider(config, process.env);
    const plansResult = await pool.query<{ planId: string; code: string; name: string; interval: string; amountMinor: number; currency: string; razorpayPlanId: string }>(`
      SELECT p.id AS "planId",p.code,p.name,pp.interval::text AS interval,pp."amountMinor",pp.currency,pp."razorpayPlanId"
      FROM plan_prices pp JOIN plans p ON p.id=pp."planId" WHERE pp."razorpayPlanId" IS NOT NULL
    `);
    const providerPlan = new Map(plansResult.rows.map((row) => [row.razorpayPlanId, row]));
    const subscriptions: Array<Record<string, unknown>> = [];
    const invoices: Array<Record<string, unknown>> = [];
    let unavailableCount = 0;
    let truncated = false;
    // Bound concurrency so a large organization history does not overwhelm the provider API.
    for (let index = 0; index < subscriptionIds.length; index += 4) {
      const group = subscriptionIds.slice(index, index + 4);
      const results = await Promise.all(group.map(async (providerId) => {
        try {
          const snapshot = await provider.fetchSubscription(providerId);
          if (snapshot.subscriptionId !== providerId) throw new Error("Provider subscription identity mismatch");
          const price = providerPlan.get(snapshot.planId ?? "");
          const fetchedInvoices = [];
          let skip = 0;
          while (true) {
            const batch = await provider.fetchSubscriptionInvoices(providerId, 100, skip);
            fetchedInvoices.push(...batch);
            if (batch.length < 100) break;
            if (skip >= 10_000) { truncated = true; break; }
            skip += 100;
          }
          return {
            subscription: {
              id: providerId, status: snapshot.status, planId: snapshot.planId ?? null,
              planCode: price?.code ?? null, planName: price?.name ?? null, interval: price?.interval ?? null,
              amountMinor: price?.amountMinor ?? null, currency: price?.currency ?? null,
              currentPeriodStart: snapshot.currentPeriodStart?.toISOString() ?? null,
              currentPeriodEnd: snapshot.currentPeriodEnd?.toISOString() ?? null,
              startAt: snapshot.startAt?.toISOString() ?? null, endedAt: snapshot.endedAt?.toISOString() ?? null,
              chargeAt: snapshot.chargeAt?.toISOString() ?? null, paidCount: snapshot.paidCount ?? null,
              totalCount: snapshot.totalCount ?? null, cancelAtCycleEnd: snapshot.cancelAtCycleEnd === true,
              hasScheduledChanges: snapshot.hasScheduledChanges === true,
            },
            invoices: fetchedInvoices.map((invoice) => ({
              id: invoice.id, subscriptionId: invoice.subscriptionId, status: invoice.status,
              paymentId: invoice.paymentId, amountMinor: invoice.amount, amountPaidMinor: invoice.amountPaid,
              currency: invoice.currency, invoiceNumber: invoice.invoiceNumber ?? null,
              url: invoice.shortUrl ?? null, billingStart: invoice.billingStart?.toISOString() ?? null,
              billingEnd: invoice.billingEnd?.toISOString() ?? null, paidAt: invoice.paidAt?.toISOString() ?? null,
              createdAt: invoice.createdAt?.toISOString() ?? null,
            })),
          };
        } catch {
          unavailableCount += 1;
          return null;
        }
      }));
      for (const result of results) if (result) {
        subscriptions.push(result.subscription);
        invoices.push(...result.invoices);
      }
    }
    subscriptions.sort((a, b) => String(b.currentPeriodEnd ?? b.startAt ?? "").localeCompare(String(a.currentPeriodEnd ?? a.startAt ?? "")));
    invoices.sort((a, b) => String(b.paidAt ?? b.createdAt ?? "").localeCompare(String(a.paidAt ?? a.createdAt ?? "")));
    HttpResponse.ok(res, { available: true, partial: unavailableCount > 0 || truncated, unavailableSubscriptions: unavailableCount, truncated, subscriptions, invoices }, "Verified Razorpay subscription and invoice history");
  },
  downloadInvoice: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const invoiceId = (req.parsedParams as { invoiceId: string }).invoiceId;
    const invoice = await new PostgresBillingInvoiceIssuanceRepository(pool).findIssuedDocument(organizationId, invoiceId);
    if (!invoice) throw new AppError("Issued invoice document was not found for this organization", 404);
    const storageDirectory = process.env.BILLING_INVOICE_STORAGE_DIR;
    if (!storageDirectory?.trim()) throw new AppError("Invoice document storage is not configured", 503);
    let document: Buffer;
    try { document = await new PrivateInvoiceDocumentStore(storageDirectory).read(invoice.documentStorageKey); }
    catch { throw new AppError("Issued invoice document is unavailable; retry after reconciliation", 503); }
    if (sha256InvoiceDocument(document) !== invoice.documentSha256) throw new AppError("Issued invoice document failed integrity verification", 503);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(`invoice-${invoice.invoiceNumber}.pdf`)}`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(document);
  },
  getUsage: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const result = await new CustomerBillingService().getUsage(requireOrganizationId(actor.organizationId));
    HttpResponse.ok(res, result, "Organization entitlement and usage summary");
  },
  previewCancellation: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const result = await cancellationService().preview(requireOrganizationId(actor.organizationId));
    HttpResponse.ok(res, result, "Core cancellation preview");
  },
  requestCancellation: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    try {
      const result = await cancellationService().request({
        organizationId: requireOrganizationId(actor.organizationId),
        idempotencyKey: req.get("Idempotency-Key") ?? "",
      });
      HttpResponse.ok(res, result, "Provider-confirmed Core cancellation state");
    } catch (error) {
      if (error instanceof SubscriptionCancellationError) throw new AppError(error.message, error.statusCode, { blockers: error.blockers });
      throw error;
    }
  },
  abandonCheckout: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const { razorpaySubscriptionId } = req.body as AbandonCheckoutDtoType;
    const idempotencyKey = req.get("Idempotency-Key")?.trim();
    if (!idempotencyKey) throw new AppError("Idempotency-Key is required", 400);
    const pending = await pool.query<{ id: string }>(
      `SELECT id FROM organization_subscriptions
       WHERE "organizationId"=$1 AND status='PENDING_AUTHORIZATION' AND "razorpaySubscriptionId"=$2
       ORDER BY "createdAt" DESC LIMIT 1`,
      [organizationId, razorpaySubscriptionId],
    );
    const target = pending.rows[0];
    if (!target) throw new AppError("This checkout is no longer awaiting authorization. Refresh Billing to check its status.", 409);
    try {
      const result = await cancellationService().request({
        organizationId,
        subscriptionId: target.id,
        idempotencyKey,
        pendingCheckoutOnly: true,
        reason: "Razorpay checkout dismissed before payment authorization",
      });
      HttpResponse.ok(res, result, "Unauthorised checkout cleared; existing access remains unchanged");
    } catch (error) {
      if (error instanceof SubscriptionCancellationError) throw new AppError(error.message, error.statusCode, { blockers: error.blockers });
      throw error;
    }
  },
  startSubscriptionRenewal: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const idempotencyKey = req.get("Idempotency-Key")?.trim();
    if (!idempotencyKey) throw new AppError("Idempotency-Key is required", 400);
    const current = (await new CustomerBillingService().getSubscription(organizationId, { limit: 1, offset: 0 }))?.subscription;
    if (!current?.paidAccessActive || !current.providerSubscriptionId || !current.currentPeriodEnd || !current.cancelAtPeriodEnd) {
      throw new AppError("Renewal authorization is available after auto-renewal has been cancelled on an active paid subscription", 409);
    }
    if (current.currentPeriodEnd.getTime() <= Date.now()) throw new AppError("The paid period has ended. Choose a plan below to reactivate access.", 409);
    const config = readRazorpayConfig(process.env);
    if (!config.enabled || !config.keyId || !config.keySecret) throw new AppError("Razorpay renewal checkout is not configured", 503);
    const provider = createConfiguredRazorpayProvider(config, process.env);
    const catalog = await pool.query<{ planPriceId: string; planCode: string; planName: string; interval: "MONTH" | "YEAR";
      amountMinor: number; currency: string; razorpayPlanId: string }>(`
      SELECT pp.id AS "planPriceId",p.code AS "planCode",p.name AS "planName",pp.interval::text AS interval,
        pp."amountMinor",pp.currency,pp."razorpayPlanId"
      FROM organization_subscriptions s JOIN plan_prices pp ON pp.id=s."planPriceId"
      JOIN plans p ON p.id=pp."planId"
      WHERE s.id=$1 AND s."organizationId"=$2 AND pp."isApproved"=true
        AND pp."razorpayPlanId" IS NOT NULL AND pp."amountMinor" IS NOT NULL`, [current.id, organizationId]);
    const target = catalog.rows[0];
    if (!target || target.planCode !== current.planCode || target.interval !== current.interval || target.currency !== current.currency) {
      throw new AppError("The current plan price is no longer linked to an approved Razorpay price. Contact support before renewing.", 409);
    }
    const source = await provider.fetchSubscription(current.providerSubscriptionId);
    const sourceState = source.status.toLowerCase();
    const providerBoundary = sourceState === "active" ? source.currentPeriodEnd : sourceState === "cancelled" ? source.startAt : null;
    if (source.subscriptionId !== current.providerSubscriptionId || source.planId !== current.providerPlanId ||
        !providerBoundary || Math.floor(providerBoundary.getTime() / 1000) !== Math.floor(current.currentPeriodEnd.getTime() / 1000)) {
      throw new AppError("Razorpay could not confirm the cancelled subscription and its renewal date. Sync Billing and retry.", 409);
    }
    if (source.hasScheduledChanges) {
      throw new AppError("A different plan change is already scheduled with Razorpay. Cancel or complete it before renewing this plan.", 409);
    }
    const priorResult = await pool.query<{ id: string; status: string; replacementProviderSubscriptionId: string | null; effectiveAt: Date; providerOperationId: string | null }>(`
      SELECT id,status,"replacementProviderSubscriptionId","effectiveAt","providerOperationId"
      FROM billing_subscription_replacements
      WHERE "organizationId"=$1 AND "sourceSubscriptionId"=$2 AND kind='RENEWAL'
        AND status IN ('CREATING','AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED')
      ORDER BY "createdAt" DESC LIMIT 1`, [organizationId, current.id]);
    let renewal = priorResult.rows[0];
    if (renewal && renewal.effectiveAt.getTime() !== current.currentPeriodEnd.getTime()) {
      throw new AppError("A renewal is already pending for a different period end. Refresh Billing and contact support.", 409);
    }
    if (renewal?.status === "AUTHORIZED") {
      HttpResponse.ok(res, { completed: true, status: "SCHEDULED", kind: "RENEWAL", effectiveAt: renewal.effectiveAt.toISOString(), planName: target.planName }, "Plan renewal is already authorized");
      return;
    }
    if (renewal?.status === "RECONCILIATION_REQUIRED") {
      throw new AppError("The previous renewal authorization needs provider reconciliation. No new checkout has been started; contact support before retrying.", 409);
    }
    if (!renewal) {
      const id = randomUUID();
      const inserted = await pool.query(`INSERT INTO billing_subscription_replacements
        (id,"organizationId","sourceSubscriptionId","sourceProviderSubscriptionId","targetPlanPriceId","targetProviderPlanId","effectiveAt","idempotencyKey",kind,status)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'RENEWAL','CREATING')
        ON CONFLICT ("organizationId") WHERE status IN ('CREATING','AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED') DO NOTHING
        RETURNING id`, [id, organizationId, current.id, current.providerSubscriptionId, target.planPriceId,
        target.razorpayPlanId, current.currentPeriodEnd, `renewal:${idempotencyKey}`]);
      if (!inserted.rowCount) throw new AppError("A plan change or renewal is already pending. Refresh Billing and continue that authorization.", 409);
      renewal = { id, status: "CREATING", replacementProviderSubscriptionId: null, effectiveAt: current.currentPeriodEnd, providerOperationId: null };
    }
    let replacement = renewal.replacementProviderSubscriptionId
      ? await provider.fetchSubscription(renewal.replacementProviderSubscriptionId)
      : null;
    if (!replacement) {
      const totalCount = configuredPolicy().subscriptionTerm.cycleCounts[target.interval];
      if (typeof totalCount !== "number" || !Number.isSafeInteger(totalCount) || totalCount < 1) {
        throw new AppError("The renewal billing term is not configured for this plan interval", 409);
      }
      const operation = await new RazorpaySubscriptionOperationService(
        new PostgresBillingProviderOperationStore(pool), provider, config.mode,
      ).createSubscription({ organizationId, razorpayPlanId: target.razorpayPlanId, totalCount,
        idempotencyKey: `plan-renewal:${renewal.id}`, startAt: current.currentPeriodEnd });
      replacement = await provider.fetchSubscription(operation.subscriptionId);
      if (replacement.planId !== target.razorpayPlanId || !replacement.startAt ||
          Math.floor(replacement.startAt.getTime() / 1000) !== Math.floor(current.currentPeriodEnd.getTime() / 1000)) {
        await pool.query(`UPDATE billing_subscription_replacements SET status='RECONCILIATION_REQUIRED',"replacementProviderSubscriptionId"=$2,"providerOperationId"=$3,"updatedAt"=now() WHERE id=$1`, [renewal.id, operation.subscriptionId, operation.operationId]);
        throw new AppError("Razorpay did not confirm the replacement renewal date. No change has been applied to your current plan; contact support before retrying.", 502);
      }
      await pool.query(`UPDATE billing_subscription_replacements SET status='AWAITING_AUTHORIZATION',"replacementProviderSubscriptionId"=$2,"providerOperationId"=$3,"updatedAt"=now() WHERE id=$1`, [renewal.id, operation.subscriptionId, operation.operationId]);
    }
    if (!replacement || (renewal.replacementProviderSubscriptionId != null && replacement.subscriptionId !== renewal.replacementProviderSubscriptionId) ||
        replacement.planId !== target.razorpayPlanId || !replacement.startAt ||
        Math.floor(replacement.startAt.getTime() / 1000) !== Math.floor(current.currentPeriodEnd.getTime() / 1000)) {
      await pool.query(`UPDATE billing_subscription_replacements SET status='RECONCILIATION_REQUIRED',"updatedAt"=now() WHERE id=$1`, [renewal.id]);
      throw new AppError("Razorpay could not confirm the expected future renewal mandate. No change has been applied to current access; contact support before retrying.", 502);
    }
    HttpResponse.ok(res, { status: "AWAITING_AUTHORIZATION", replacementRequired: true, kind: "RENEWAL",
      subscriptionId: replacement.subscriptionId, keyId: config.keyId, planName: target.planName,
      planCode: target.planCode, amountMinor: target.amountMinor, currency: target.currency, interval: target.interval,
      effectiveAt: current.currentPeriodEnd.toISOString() }, "Authorize the replacement mandate to renew at period end");
  },
  cancelSubscriptionRenewal: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const idempotencyKey = req.get("Idempotency-Key")?.trim();
    if (!idempotencyKey) throw new AppError("Idempotency-Key is required", 400);
    const current = (await new CustomerBillingService().getSubscription(organizationId, { limit: 1, offset: 0 }))?.subscription;
    if (!current?.id || !current.providerSubscriptionId || !current.currentPeriodEnd || !current.paidAccessActive || !current.cancelAtPeriodEnd) {
      throw new AppError("There is no active cancelled subscription with a scheduled renewal", 409);
    }
    const rows = await pool.query<{
      id: string; status: string; effectiveAt: Date; replacementProviderSubscriptionId: string | null; targetProviderPlanId: string;
    }>(`SELECT id,status,"effectiveAt","replacementProviderSubscriptionId","targetProviderPlanId"
        FROM billing_subscription_replacements
        WHERE "organizationId"=$1 AND "sourceSubscriptionId"=$2 AND kind='RENEWAL'
          AND status IN ('CREATING','AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED','CANCELED')
        ORDER BY "createdAt" DESC LIMIT 1`, [organizationId, current.id]);
    const renewal = rows.rows[0];
    if (!renewal) throw new AppError("No scheduled renewal was found for this subscription", 404);
    if (renewal.status === "CANCELED") {
      HttpResponse.ok(res, { status: "CANCELED", alreadyCanceled: true, currentPeriodEnd: current.currentPeriodEnd }, "No scheduled renewal remains");
      return;
    }
    if (renewal.effectiveAt.getTime() <= Date.now() || current.currentPeriodEnd.getTime() <= Date.now()) {
      throw new AppError("The renewal date has arrived. Refresh Billing to manage the now-active subscription.", 409);
    }
    if (!renewal.replacementProviderSubscriptionId) {
      throw new AppError("The renewal checkout is still being prepared. Refresh Billing and retry shortly.", 409);
    }
    const config = readRazorpayConfig(process.env);
    if (!config.enabled) throw new AppError("Razorpay is unavailable", 503);
    const provider = createConfiguredRazorpayProvider(config, process.env);
    const snapshot = await provider.fetchSubscription(renewal.replacementProviderSubscriptionId);
    if (snapshot.subscriptionId !== renewal.replacementProviderSubscriptionId || snapshot.planId !== renewal.targetProviderPlanId ||
        !snapshot.startAt || Math.floor(snapshot.startAt.getTime() / 1000) !== Math.floor(renewal.effectiveAt.getTime() / 1000)) {
      throw new AppError("Razorpay could not confirm the scheduled renewal mandate. Refresh Billing before retrying.", 409);
    }
    if (snapshot.currentPeriodStart && snapshot.currentPeriodStart.getTime() >= renewal.effectiveAt.getTime()) {
      throw new AppError("The renewal has already started. Refresh Billing to manage the active subscription.", 409);
    }
    let canceledSnapshot = snapshot;
    let operationId: string | null = null;
    if (snapshot.status.toLowerCase() !== "cancelled") {
      const result = await new RazorpaySubscriptionOperationService(
        new PostgresBillingProviderOperationStore(pool), provider, config.mode,
      ).cancelSubscription({ organizationId, subscriptionId: renewal.replacementProviderSubscriptionId,
        atPeriodEnd: false, idempotencyKey: `renewal-cancel:${renewal.id}` });
      operationId = result.operationId;
      canceledSnapshot = result.snapshot;
    }
    if (canceledSnapshot.status.toLowerCase() !== "cancelled") {
      throw new AppError("Razorpay did not confirm cancellation of the future renewal. Your current paid access remains unchanged.", 409);
    }
    await pool.query(`UPDATE billing_subscription_replacements SET status='CANCELED',"updatedAt"=now()
      WHERE id=$1 AND "organizationId"=$2 AND kind='RENEWAL'
        AND status IN ('CREATING','AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED')`, [renewal.id, organizationId]);
    HttpResponse.ok(res, { status: "CANCELED", operationId, effectiveAt: renewal.effectiveAt.toISOString(),
      currentSubscriptionRemainsScheduledToEnd: true }, "Scheduled renewal cancelled; current paid access remains through period end");
  },
  previewPlanChange: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const input = req.body as PlanChangePreviewDtoType;
    const customer = new CustomerBillingService();
    const [plans, context, usage] = await Promise.all([
      customer.listPlans(organizationId),
      customer.getSubscription(organizationId, { limit: 1, offset: 0 }),
      customer.getUsage(organizationId),
    ]);
    const target = plans.plans.find((plan) => plan.code === input.planCode);
    if (!target) throw new AppError("Target plan is not available to this organization", 404);
    const currentPlanCode = context?.subscription?.entitlementActive
      ? context.subscription.planCode ?? plans.currentPlanCode
      : plans.currentPlanCode;
    const current = plans.plans.find((plan) => plan.code === currentPlanCode);
    const hasAuthorizedRenewal = context?.subscription?.id
      ? Boolean((await pool.query(
          `SELECT 1 FROM billing_subscription_replacements
           WHERE "organizationId"=$1 AND "sourceSubscriptionId"=$2 AND kind='RENEWAL'
             AND status='AUTHORIZED'
           LIMIT 1`,
          [organizationId, context.subscription.id],
        )).rowCount)
      : false;
    const result = planChangePreview({
      currentPlanCode,
      currentInterval: context?.subscription?.interval ?? null,
      targetPlanCode: input.planCode,
      targetInterval: input.interval,
      currentFeatures: current?.features ?? {},
      targetFeatures: target.features,
      targetLimits: target.limits,
      usage: {
        vendors: usage.usage.vendors,
        employees: usage.usage.employees,
        superAdmins: usage.usage.superAdmins,
        storageUsedMb: usage.usage.storageUsedMb,
      },
      priceAvailable: target.prices.some((price) => price.interval === input.interval),
      subscriptionStatus: hasAuthorizedRenewal ? "ACTIVE" : (context?.subscription?.status ?? null),
    });
    HttpResponse.ok(res, result, "Read-only Core plan-change preview");
  },
  requestPlanChange: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    try {
      const organizationId = requireOrganizationId(actor.organizationId);
      const input = req.body as PlanChangePreviewDtoType & { timing?: "now" | "cycle_end" };
      if (!req.get("Idempotency-Key")?.trim()) throw new AppError("Idempotency-Key is required", 400);
      const configured = await new CustomerBillingService().listPlans(organizationId);
      const subscription = await new CustomerBillingService().getSubscription(organizationId, { limit: 1, offset: 0 });
      const current = subscription?.subscription;
      if (!current?.providerSubscriptionId || !current.paidAccessActive || !current.currentPeriodEnd) throw new AppError("An active paid Razorpay subscription is required", 409);
      const pendingRenewal = await pool.query<{ id: string; replacementProviderSubscriptionId: string | null; status: string }>(
        `SELECT id,"replacementProviderSubscriptionId",status FROM billing_subscription_replacements
         WHERE "organizationId"=$1 AND "sourceSubscriptionId"=$2 AND kind='RENEWAL'
           AND status IN ('CREATING','AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED')
         LIMIT 1`,
        [organizationId, current.id],
      );
      const hasAuthorizedRenewal = pendingRenewal.rows[0]?.status === "AUTHORIZED";
      if (!hasAuthorizedRenewal && (current.cancelAtPeriodEnd || current.status === "SCHEDULED_CANCELLATION")) {
        throw new AppError("A plan change cannot be requested while cancellation is scheduled. Renew or keep your subscription first.", 409);
      }
      const timing = input.timing ?? "cycle_end";
      // Immediate upgrades must use the dedicated quote + one-checkout flow;
      // PATCHing the recurring plan directly would bypass the prorated amount.
      if (timing === "now") throw new AppError("Use the prorated checkout to upgrade now", 409);
      const plan = configured.plans.find((item) => item.code === input.planCode);
      // Resolve the provider-linked price directly. The buyer catalog may hide
      // checkout actions while the subscription-change API still needs to see
      // an already configured plan for a zero-charge renewal change.
      const targetPriceRows = await pool.query<{ planPriceId: string; amountMinor: number; currency: string; razorpayPlanId: string }>(`
        SELECT pp.id AS "planPriceId",pp."amountMinor",pp.currency,pp."razorpayPlanId"
        FROM plan_prices pp JOIN plans p ON p.id=pp."planId"
        WHERE p.code=$1 AND p."isActive"=true AND p."isInternal"=false AND p."publicationStatus"='PUBLIC'
          AND pp.interval=$2::"BillingInterval" AND pp."isApproved"=true AND pp."amountMinor" IS NOT NULL
          AND pp."razorpayPlanId" IS NOT NULL AND pp."effectiveFrom"<=clock_timestamp()
          AND (pp."effectiveUntil" IS NULL OR pp."effectiveUntil">clock_timestamp())
        ORDER BY pp.version DESC,pp."effectiveFrom" DESC LIMIT 1
      `, [input.planCode, input.interval]);
      const price = targetPriceRows.rows[0];
      if (!plan || !price) throw new AppError("The selected plan and billing interval do not have an active Razorpay price", 409);
      const changeDirection = classifyCustomerPlanChange({
        currentPlanCode: current.planCode ?? "",
        targetPlanCode: plan.code,
        currentInterval: current.interval ?? null,
        targetInterval: input.interval,
        currentAmountMinor: current.amountMinor,
        targetAmountMinor: price.amountMinor,
      });
      const changeBlocker = customerPlanChangeBlocker(changeDirection);
      if (changeBlocker) throw new AppError(changeBlocker, 409);
      const providerConfig = readRazorpayConfig(process.env);
      if (!providerConfig.enabled) throw new AppError("Razorpay is unavailable", 503);
      const provider = createConfiguredRazorpayProvider(providerConfig);
      const idempotencyKey = req.get("Idempotency-Key")!.trim();
      const targetPriceId = price.planPriceId;
      const sourcePlan = await pool.query<{ razorpayPlanId: string | null }>(`SELECT pp."razorpayPlanId" FROM organization_subscriptions s JOIN plan_prices pp ON pp.id=s."planPriceId" WHERE s.id=$1 AND s."organizationId"=$2`, [current.id, organizationId]);
      const liveSource = await provider.fetchSubscription(current.providerSubscriptionId);
      const liveStatus = liveSource.status.toLowerCase();
      const sourceMatches = liveSource.subscriptionId === current.providerSubscriptionId &&
        (!sourcePlan.rows[0]?.razorpayPlanId || liveSource.planId === sourcePlan.rows[0].razorpayPlanId);
      const validSourceStatus =
        liveStatus === "active" ||
        liveStatus === "authenticated" ||
        (hasAuthorizedRenewal && liveStatus === "cancelled");
      const effectiveAt = liveSource.currentPeriodEnd ?? liveSource.chargeAt ?? liveSource.startAt ?? new Date(current.currentPeriodEnd);
      if (!sourceMatches || !validSourceStatus || !effectiveAt) {
        throw new AppError("Razorpay could not confirm the active source plan and its renewal date. Sync Billing and retry.", 409);
      }
      if (effectiveAt.getTime() <= Date.now()) throw new AppError("A future, provider-confirmed renewal date is required", 409);
      // Only supersede an existing renewal AFTER all source/price/date checks pass.
      if (pendingRenewal.rows[0]) {
        const renewalRow = pendingRenewal.rows[0];
        const renewalConfig = readRazorpayConfig(process.env);
        if (renewalRow.replacementProviderSubscriptionId && renewalConfig.enabled) {
          const renewalProvider = createConfiguredRazorpayProvider(renewalConfig, process.env);
          const snap = await renewalProvider.fetchSubscription(renewalRow.replacementProviderSubscriptionId).catch(() => null);
          if (snap && snap.status.toLowerCase() !== "cancelled") {
            await new RazorpaySubscriptionOperationService(
              new PostgresBillingProviderOperationStore(pool), renewalProvider, renewalConfig.mode,
            ).cancelSubscription({
              organizationId,
              subscriptionId: renewalRow.replacementProviderSubscriptionId,
              atPeriodEnd: false,
              idempotencyKey: `renewal-superseded-by-plan-change:${renewalRow.id}:${Date.now()}`,
            }).catch(() => undefined);
          }
        }
        await pool.query(
          `UPDATE billing_subscription_replacements SET status='CANCELED',"updatedAt"=now() WHERE id=$1 AND "organizationId"=$2`,
          [renewalRow.id, organizationId],
        );
      }
      // Razorpay rejects in-place plan updates for domestic-card mandates. Use
      // a second subscription with start_at bound to the existing period end.
      // The current subscription stays authoritative until the replacement is
      // authorized and the renewal boundary is reached.
      const priorRows = await pool.query<{
        id: string; targetPlanPriceId: string; effectiveAt: Date; status: string;
        replacementProviderSubscriptionId: string | null; idempotencyKey: string; kind: string;
      }>(`SELECT id,"targetPlanPriceId","effectiveAt",status,"replacementProviderSubscriptionId","idempotencyKey",kind
          FROM billing_subscription_replacements WHERE "organizationId"=$1
            AND kind='PLAN_CHANGE'
            AND status IN ('CREATING','AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED')
          ORDER BY "createdAt" DESC LIMIT 1`, [organizationId]);
      let replacement = priorRows.rows[0];
      if (replacement && (replacement.targetPlanPriceId !== targetPriceId || replacement.effectiveAt.getTime() !== effectiveAt.getTime())) {
        throw new AppError("Another plan change is awaiting authorization or renewal. Complete or cancel it before selecting a different plan.", 409);
      }
      if (!replacement) {
        const id = randomUUID();
        const inserted = await pool.query(`INSERT INTO billing_subscription_replacements
          (id,"organizationId","sourceSubscriptionId","sourceProviderSubscriptionId","targetPlanPriceId","targetProviderPlanId","effectiveAt","idempotencyKey",status)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'CREATING')
          ON CONFLICT ("organizationId") WHERE status IN ('CREATING','AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED') DO NOTHING
          RETURNING id`, [id, organizationId, current.id, current.providerSubscriptionId, targetPriceId, price.razorpayPlanId, effectiveAt, idempotencyKey]);
        if (!inserted.rowCount) throw new AppError("A plan change was started concurrently. Refresh Billing and continue the existing authorization.", 409);
        replacement = { id, targetPlanPriceId: targetPriceId, effectiveAt, status: "CREATING", replacementProviderSubscriptionId: null, idempotencyKey, kind: "PLAN_CHANGE" };
      }
      if (replacement.status === "AUTHORIZED") {
        HttpResponse.ok(res, { status: "SCHEDULED", replacementRequired: true,
          effectiveAt: replacement.effectiveAt.toISOString(), planCode: input.planCode, interval: input.interval },
        "Replacement subscription is already scheduled");
        return;
      }
      let created = replacement.replacementProviderSubscriptionId
        ? await provider.fetchSubscription(replacement.replacementProviderSubscriptionId)
        : null;
      let providerOperationId: string | null = null;
      if (!created) {
        const totalCount = configuredPolicy().subscriptionTerm.cycleCounts[input.interval] ?? (input.interval === "YEAR" ? 100 : 1200);
        const op = await new RazorpaySubscriptionOperationService(
          new PostgresBillingProviderOperationStore(pool), provider, providerConfig.mode,
        ).createSubscription({ organizationId, razorpayPlanId: price.razorpayPlanId, totalCount,
          idempotencyKey: `plan-replacement:${replacement.id}`, startAt: effectiveAt });
        created = await provider.fetchSubscription(op.subscriptionId);
        providerOperationId = op.operationId;
        if (created.planId !== price.razorpayPlanId || !created.startAt || Math.floor(created.startAt.getTime() / 1000) !== Math.floor(effectiveAt.getTime() / 1000)) {
          await pool.query(`UPDATE billing_subscription_replacements SET status='RECONCILIATION_REQUIRED',"replacementProviderSubscriptionId"=$2,"providerOperationId"=$3,"updatedAt"=now() WHERE id=$1`, [replacement.id, op.subscriptionId, op.operationId]);
          throw new AppError("Razorpay created a replacement subscription but did not confirm its plan and renewal date. Contact support before retrying.", 502);
        }
        await pool.query(`UPDATE billing_subscription_replacements SET status='AWAITING_AUTHORIZATION',"replacementProviderSubscriptionId"=$2,"providerOperationId"=$3,"updatedAt"=now() WHERE id=$1`, [replacement.id, op.subscriptionId, op.operationId]);
      }
      HttpResponse.ok(res, { status: "AWAITING_AUTHORIZATION", replacementRequired: true,
        subscriptionId: created.subscriptionId, keyId: providerConfig.keyId, planName: plan.name,
        planCode: plan.code, amountMinor: price.amountMinor, currency: price.currency, interval: input.interval, kind: "PLAN_CHANGE",
        effectiveAt: effectiveAt.toISOString(), operationId: providerOperationId },
      "Authorize the replacement subscription to schedule the plan change");
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof RazorpayProviderError) {
        const reason = error.providerDescription || error.providerCode || "provider rejected the request";
        throw new AppError(`Could not create the replacement subscription: ${reason}`, 502, { providerCode: error.providerCode ?? null });
      }
      throw error;
    }
  },
  verifyReplacementPlanChange: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const data = req.body as CheckoutVerificationDtoType;
    const providerConfig = readRazorpayConfig(process.env);
    if (!providerConfig.enabled || !providerConfig.keySecret) throw new AppError("Razorpay verification is unavailable", 503);
    if (!verifyCheckoutSignature({ paymentId: data.razorpay_payment_id, subscriptionId: data.razorpay_subscription_id,
      signature: data.razorpay_signature, keySecret: providerConfig.keySecret })) throw new AppError("Razorpay checkout signature verification failed", 400);
    const rows = await pool.query<{
      id: string; status: string; sourceSubscriptionId: string; sourceProviderSubscriptionId: string;
      targetProviderPlanId: string; effectiveAt: Date; replacementProviderSubscriptionId: string; kind: string;
    }>(`SELECT id,status,"sourceSubscriptionId","sourceProviderSubscriptionId","targetProviderPlanId","effectiveAt","replacementProviderSubscriptionId",kind
        FROM billing_subscription_replacements WHERE "organizationId"=$1 AND "replacementProviderSubscriptionId"=$2
        AND status IN ('AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED')`, [organizationId, data.razorpay_subscription_id]);
    const replacement = rows.rows[0];
    if (!replacement) throw new AppError("No pending plan replacement matches this Razorpay checkout", 404);
    const providerConfigNow = readRazorpayConfig(process.env);
    const provider = createConfiguredRazorpayProvider(providerConfigNow, process.env);
    const snapshot = await provider.fetchSubscription(replacement.replacementProviderSubscriptionId);
    if (snapshot.subscriptionId !== replacement.replacementProviderSubscriptionId || snapshot.planId !== replacement.targetProviderPlanId ||
        !snapshot.startAt || Math.floor(snapshot.startAt.getTime() / 1000) !== Math.floor(replacement.effectiveAt.getTime() / 1000) ||
        !["authenticated", "active"].includes(snapshot.status.toLowerCase())) {
      throw new AppError("Razorpay has not confirmed authorization for the correct plan and renewal date", 409);
    }
    const current = await new CustomerBillingService().getSubscription(organizationId, { limit: 1, offset: 0 });
    if (!current?.subscription || current.subscription.id !== replacement.sourceSubscriptionId ||
        current.subscription.providerSubscriptionId !== replacement.sourceProviderSubscriptionId) {
      throw new AppError("The source subscription changed before replacement authorization. Contact support.", 409);
    }
    if (replacement.kind === "RENEWAL" && !current.subscription.paidAccessActive) {
      throw new AppError("Renewal can only be authorized while the current paid period is still active", 409);
    }
    // Publish the authorized replacement before touching the old mandate so
    // its cancellation webhook can preserve local paid access even if it is
    // delivered immediately while this request is still running.
    await pool.query(`UPDATE billing_subscription_replacements SET status='AUTHORIZED',"updatedAt"=now()
      WHERE id=$1 AND status IN ('AWAITING_AUTHORIZATION','RECONCILIATION_REQUIRED')`, [replacement.id]);
    try {
      const sourceLive = await provider.fetchSubscription(replacement.sourceProviderSubscriptionId);
      const sourceLiveStatus = sourceLive.status.toLowerCase();
      if (replacement.kind === "RENEWAL" && !current.subscription.cancelAtPeriodEnd &&
          sourceLiveStatus !== "cancelled" && sourceLiveStatus !== "completed") {
        throw new Error("Renewal requires the source subscription to be scheduled to end");
      }
      if (sourceLiveStatus !== "cancelled" && sourceLiveStatus !== "completed") {
        const cancel = await new RazorpaySubscriptionOperationService(
          new PostgresBillingProviderOperationStore(pool), provider, providerConfigNow.mode,
        ).cancelSubscription({
          organizationId,
          subscriptionId: replacement.sourceProviderSubscriptionId,
          // Stop the old renewal mandate as soon as Razorpay has authorized
          // its replacement. BidMI retains paid access through currentPeriodEnd.
          atPeriodEnd: false,
          idempotencyKey: `replacement-cancel:${replacement.id}`,
        });
        const cancelStatus = cancel.snapshot.status.toLowerCase();
        if (cancelStatus !== "cancelled" && cancelStatus !== "completed") {
          throw new Error("Razorpay did not return a terminal source-subscription status");
        }
      }
    } catch {
      await pool.query(`UPDATE billing_subscription_replacements SET status='RECONCILIATION_REQUIRED',"updatedAt"=now()
        WHERE id=$1 AND status IN ('AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED')`, [replacement.id]);
      throw new AppError("Razorpay authorized the replacement, but cancellation of the old renewal mandate is not confirmed yet. Refresh Billing before retrying.", 502);
    }
    await pool.query(`UPDATE billing_subscription_replacements SET status='AUTHORIZED',"updatedAt"=now() WHERE id=$1`, [replacement.id]);
    await pool.query(`UPDATE organization_subscriptions SET "cancelAtPeriodEnd"=true,version=version+1,"updatedAt"=now()
      WHERE id=$1 AND "organizationId"=$2 AND "razorpaySubscriptionId"=$3`, [replacement.sourceSubscriptionId, organizationId, replacement.sourceProviderSubscriptionId]);
    HttpResponse.ok(res, { status: "SCHEDULED", effectiveAt: replacement.effectiveAt.toISOString(),
      replacementSubscriptionId: replacement.replacementProviderSubscriptionId, paidAccessUntilPeriodEnd: true },
    "Replacement subscription authorized; current paid access remains through its period end");
  },
  getScheduledPlanChange: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const subscription = await new CustomerBillingService().getSubscription(organizationId, { limit: 1, offset: 0 });
    const providerId = subscription?.subscription?.providerSubscriptionId;
    if (!providerId || !subscription?.subscription?.paidAccessActive) {
      HttpResponse.ok(res, { available: false, scheduledChanges: null }, "No active paid Razorpay subscription");
      return;
    }
    const replacement = await pool.query<{ id: string; planCode: string; name: string; interval: string; amountMinor: number; currency: string; effectiveAt: Date; status: string; replacementProviderSubscriptionId: string | null; kind: string }>(`
      SELECT r.id,p.code AS "planCode",p.name,pp.interval::text AS interval,pp."amountMinor",pp.currency,r."effectiveAt",r.status,r."replacementProviderSubscriptionId",r.kind
      FROM billing_subscription_replacements r
      JOIN plan_prices pp ON pp.id=r."targetPlanPriceId"
      JOIN plans p ON p.id=pp."planId"
      WHERE r."organizationId"=$1 AND r."sourceProviderSubscriptionId"=$2
        AND r.status IN ('AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED')
      ORDER BY r."createdAt" DESC LIMIT 1`, [organizationId, providerId]);
    if (replacement.rows[0]) {
      const row = replacement.rows[0];
      HttpResponse.ok(res, { available: true, hasScheduledChanges: row.status === "AUTHORIZED",
        replacementRequired: true, replacementKind: row.kind,
        replacementAuthorizationPending: row.status === "AWAITING_AUTHORIZATION",
        changeScheduledAt: row.effectiveAt, target: { code: row.planCode, name: row.name, interval: row.interval,
          amountMinor: row.amountMinor, currency: row.currency, effectiveAt: row.effectiveAt },
        replacementCheckout: row.status === "AWAITING_AUTHORIZATION" && row.replacementProviderSubscriptionId
          ? { subscriptionId: row.replacementProviderSubscriptionId, keyId: process.env.RAZORPAY_KEY_ID, planName: row.name, kind: row.kind }
          : null, scheduledChanges: null },
      "Replacement subscription plan change status");
      return;
    }
    const config = readRazorpayConfig(process.env);
    if (!config.enabled) throw new AppError("Razorpay is unavailable", 503);
    const provider = createConfiguredRazorpayProvider(config, process.env);
    let snapshot: Awaited<ReturnType<typeof provider.fetchSubscription>>;
    try {
      snapshot = await provider.fetchSubscription(providerId);
    } catch {
      throw new AppError("Razorpay subscription status is temporarily unavailable. Refresh Billing and try again.", 502);
    }
    if (snapshot.subscriptionId !== providerId) throw new AppError("Razorpay returned a different subscription", 502);
    const target = await pool.query<{ code: string; name: string; interval: string; amountMinor: number | null; effectiveAt: Date | null }>(`
        SELECT p.code,p.name,pp.interval::text AS interval,pp."amountMinor",s."scheduledPlanEffectiveAt" AS "effectiveAt"
        FROM organization_subscriptions s JOIN plan_prices pp ON pp.id=s."scheduledPlanPriceId" JOIN plans p ON p.id=pp."planId"
        WHERE s.id=$1 AND s."organizationId"=$2`, [subscription.subscription.id, organizationId]);
    if (!snapshot.hasScheduledChanges) {
      // Razorpay is authoritative. Remove a stale local target after a
      // provider read confirms there is no scheduled plan update.
      if (target.rowCount) await pool.query(`UPDATE organization_subscriptions SET "scheduledPlanPriceId"=NULL,"scheduledPlanEffectiveAt"=NULL,
          version=version+1,"updatedAt"=now() WHERE id=$1 AND "organizationId"=$2 AND "razorpaySubscriptionId"=$3`,
      [subscription.subscription.id, organizationId, providerId]);
      HttpResponse.ok(res, { available: true, hasScheduledChanges: false, changeScheduledAt: null, target: null, scheduledChanges: null }, "No scheduled Razorpay plan change");
      return;
    }
    if (!provider.fetchScheduledSubscriptionChanges) throw new AppError("Scheduled plan changes are unavailable", 503);
    let scheduledChanges: Record<string, unknown>;
    try {
      scheduledChanges = await provider.fetchScheduledSubscriptionChanges(providerId);
    } catch {
      throw new AppError("Razorpay has a scheduled plan change, but its details could not be loaded. Refresh Billing and try again.", 502);
    }
    HttpResponse.ok(res, { available: true, hasScheduledChanges: snapshot.hasScheduledChanges === true,
      changeScheduledAt: snapshot.changeScheduledAt ?? target.rows[0]?.effectiveAt ?? null,
      target: target.rows[0] ?? null, scheduledChanges }, "Razorpay scheduled subscription changes");
  },
  cancelScheduledPlanChange: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const idempotencyKey = req.get("Idempotency-Key")?.trim();
    if (!idempotencyKey) throw new AppError("Idempotency-Key is required", 400);
    const subscription = await new CustomerBillingService().getSubscription(organizationId, { limit: 1, offset: 0 });
    const providerId = subscription?.subscription?.providerSubscriptionId;
    if (!providerId || !subscription?.subscription?.paidAccessActive) throw new AppError("An active paid Razorpay subscription is required", 409);
    const config = readRazorpayConfig(process.env);
    if (!config.enabled) throw new AppError("Razorpay is unavailable", 503);
    const provider = createConfiguredRazorpayProvider(config, process.env);
    try {
      const replacementRows = await pool.query<{
        id: string; status: string; effectiveAt: Date; replacementProviderSubscriptionId: string | null; targetProviderPlanId: string;
      }>(
        `SELECT id,status,"effectiveAt","replacementProviderSubscriptionId","targetProviderPlanId"
         FROM billing_subscription_replacements
         WHERE "organizationId"=$1 AND "sourceSubscriptionId"=$2 AND kind='PLAN_CHANGE'
           AND status IN ('CREATING','AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED')
         ORDER BY "createdAt" DESC LIMIT 1`,
        [organizationId, subscription.subscription.id],
      );
      const replacement = replacementRows.rows[0];
      if (replacement) {
        if (replacement.effectiveAt.getTime() <= Date.now() || (subscription.subscription.currentPeriodEnd && subscription.subscription.currentPeriodEnd.getTime() <= Date.now())) {
          throw new AppError("The scheduled plan change date has arrived. Refresh Billing to manage the subscription.", 409);
        }
        let operationId: string | null = null;
        if (replacement.replacementProviderSubscriptionId) {
          const snapshot = await provider.fetchSubscription(replacement.replacementProviderSubscriptionId);
          if (snapshot.currentPeriodStart && snapshot.currentPeriodStart.getTime() >= replacement.effectiveAt.getTime()) {
            throw new AppError("The scheduled plan change has already started. Refresh Billing to manage the active subscription.", 409);
          }
          let canceledSnapshot = snapshot;
          if (snapshot.status.toLowerCase() !== "cancelled") {
            const cancelResult = await new RazorpaySubscriptionOperationService(
              new PostgresBillingProviderOperationStore(pool), provider, config.mode,
            ).cancelSubscription({
              organizationId,
              subscriptionId: replacement.replacementProviderSubscriptionId,
              atPeriodEnd: false,
              idempotencyKey: `plan-change-cancel:${replacement.id}`,
            });
            operationId = cancelResult.operationId;
            canceledSnapshot = cancelResult.snapshot;
          }
          if (canceledSnapshot.status.toLowerCase() !== "cancelled") {
            throw new AppError("Razorpay did not confirm cancellation of the scheduled plan change. Your current paid access remains unchanged.", 409);
          }
        }
        await pool.query(
          `UPDATE billing_subscription_replacements SET status='CANCELED',"updatedAt"=now()
           WHERE id=$1 AND "organizationId"=$2 AND kind='PLAN_CHANGE'
             AND status IN ('CREATING','AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED')`,
          [replacement.id, organizationId],
        );
        await pool.query(
          `UPDATE organization_subscriptions SET "scheduledPlanPriceId"=NULL,"scheduledPlanEffectiveAt"=NULL,version=version+1,"updatedAt"=now()
           WHERE "organizationId"=$1 AND "razorpaySubscriptionId"=$2`,
          [organizationId, providerId],
        );
        HttpResponse.ok(res, { status: "CANCELED", operationId, replacementCanceled: true }, "Scheduled plan change cancelled; current plan remains through period end");
        return;
      }

      const result = await new RazorpaySubscriptionOperationService(
        new PostgresBillingProviderOperationStore(pool), provider, config.mode,
      ).cancelScheduledSubscriptionChanges({ organizationId, subscriptionId: providerId, idempotencyKey });
      await pool.query(`UPDATE organization_subscriptions SET "scheduledPlanPriceId"=NULL,"scheduledPlanEffectiveAt"=NULL,version=version+1,"updatedAt"=now()
        WHERE "organizationId"=$1 AND "razorpaySubscriptionId"=$2`, [organizationId, providerId]);
      HttpResponse.ok(res, { status: "CANCELED", operationId: result.operationId, replayed: result.replayed }, "Razorpay confirmed scheduled plan change cancellation");
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof Error && error.name === "ProviderOperationReconciliationRequiredError") throw new AppError("Razorpay could not confirm cancellation of the scheduled plan change. Refresh billing before retrying.", 409);
      throw error;
    }
  },
  getPendingPlanChange: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const [subscription, pendingChange, latestChange] = await Promise.all([
      new CustomerBillingService().getSubscription(organizationId, { limit: 1, offset: 0 }),
      new PlanChangeRequestService().getPending(organizationId),
      new PlanChangeRequestService().getLatest(organizationId),
    ]);
    const executionEnabled = isPlanChangeExecutionEnabled();
    HttpResponse.ok(res, {
      available: executionEnabled,
      pendingChange,
      latestChange,
      subscriptionId: subscription?.subscription?.id ?? null,
      blockers: executionEnabled ? [] : ["Plan change execution is currently awaiting production commercial authorization"],
    }, "Core pending plan change");
  },
  withdrawPendingPlanChange: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const requestId = ((req.parsedParams ?? req.params) as { requestId: string }).requestId;
    try {
      const result = await new PlanChangeExecutionService().cancel({
        organizationId: requireOrganizationId(actor.organizationId),
        requestId,
        actorUserId: actor.sub,
      });
      HttpResponse.ok(res, result, "Plan change request withdrawn; subscription and entitlements remain unchanged");
    } catch (error) {
      if (error instanceof PlanChangeExecutionError) throw new AppError(error.message, error.statusCode);
      if (error instanceof PlanChangeRequestError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  authorizePlanChange: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const requestId = ((req.parsedParams ?? req.params) as { requestId: string }).requestId;
    try {
      const result = await planChangeExecutionService().authorizePayment({
        organizationId,
        requestId,
        actorUserId: actor.sub,
        idempotencyKey: req.get("Idempotency-Key") ?? randomUUID(),
      });
      HttpResponse.ok(res, result, "Plan change payment authorization prepared");
    } catch (error) {
      if (error instanceof PlanChangeExecutionError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  confirmPlanChangePayment: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const requestId = ((req.parsedParams ?? req.params) as { requestId: string }).requestId;
    const payment = req.body as { paymentId: string; amountMinor: number; currency: string; signature?: string; orderId?: string };
    try {
      const result = await planChangeExecutionService().confirmPaymentAndExecute({
        organizationId,
        requestId,
        actorUserId: actor.sub,
        payment,
      });
      HttpResponse.ok(res, result, "Plan change executed successfully");
    } catch (error) {
      if (error instanceof PlanChangeExecutionError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  createCoreCheckout: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    try {
      const data = await checkoutService(isLocalTestSandbox(process.env)).createCheckout({
        actor,
        ...(req.body as CoreCheckoutDtoType),
        idempotencyKey: req.get("Idempotency-Key") ?? "",
      });
      HttpResponse.created(res, data, "Checkout authorization prepared");
    } catch (error) {
      if (error instanceof CoreCheckoutError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  enrollTrial: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    try {
      const service = new TrialEnrollmentService(
        new PostgresTrialEnrollmentRepository(pool),
      );
      const result = await service.enroll({
        ...req.body as TrialEnrollmentDtoType,
        organizationId: requireOrganizationId(actor.organizationId),
        actorUserId: actor.sub,
        idempotencyKey: req.get("Idempotency-Key") ?? "",
      });
      HttpResponse.ok(res, result, "Basic free trial activated");
    } catch (error) {
      if (error instanceof TrialEnrollmentError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  acknowledgeTrialWelcome: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const now = new Date();
    const updated = await pool.query<{ id: string; trialWelcomeAcknowledgedAt: Date }>(
      `WITH applicable_trial AS (
         SELECT s."id" FROM "organization_subscriptions" s
         JOIN "trial_catalog_entries" tc ON tc."id"=s."trialCatalogEntryId"
         JOIN "plans" p ON p."id"=tc."planId"
         WHERE s."organizationId"=$1 AND s."status"='TRIALING' AND s."trialEndsAt" IS NOT NULL AND s."trialEndsAt">$2
           AND tc.enabled=true AND p."code"='BASIC'
         ORDER BY s."createdAt" DESC LIMIT 1 FOR UPDATE OF s
       )
       UPDATE "organization_subscriptions" s
       SET "trialWelcomeAcknowledgedAt" = COALESCE("trialWelcomeAcknowledgedAt", $2), "updatedAt" = $2
       FROM applicable_trial t WHERE s."id"=t."id"
       RETURNING s."id", s."trialWelcomeAcknowledgedAt"`,
      [organizationId, now],
    );
    if (!updated.rowCount) {
      throw new AppError("No active trial found to acknowledge.", 404);
    }
    HttpResponse.ok(res, {
      acknowledged: true,
      trialWelcomeAcknowledgedAt: updated.rows[0]!.trialWelcomeAcknowledgedAt.toISOString(),
    }, "Trial welcome acknowledged");
  },
  simulateCapture: async (req: Request, res: Response) => {
    if (process.env.BIDMI_LOCAL_BILLING_FAKE_PROVIDER !== "enabled") {
      throw new AppError("Local provider simulator is disabled", 404);
    }
    const { subscriptionId } = req.body as { subscriptionId?: string };
    if (!subscriptionId) {
      throw new AppError("subscriptionId is required", 400);
    }
    const fakePort = process.env.BIDMI_TEST_FAKE_PROVIDER_PORT || "62461";
    try {
      const response = await fetch(`http://127.0.0.1:${fakePort}/__test__/capture`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subscriptionId }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new AppError(data?.error || "Provider simulator error", response.status);
      }
      HttpResponse.ok(res, data, "Simulated payment captured");
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(`Failed to reach local provider simulator: ${err.message}`, 502);
    }
  },
  simulateFail: async (req: Request, res: Response) => {
    if (process.env.BIDMI_LOCAL_BILLING_FAKE_PROVIDER !== "enabled") {
      throw new AppError("Local provider simulator is disabled", 404);
    }
    const { subscriptionId } = req.body as { subscriptionId?: string };
    if (!subscriptionId) {
      throw new AppError("subscriptionId is required", 400);
    }
    const fakePort = process.env.BIDMI_TEST_FAKE_PROVIDER_PORT || "62461";
    try {
      const response = await fetch(`http://127.0.0.1:${fakePort}/__test__/fail`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subscriptionId }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new AppError(data?.error || "Provider simulator error", response.status);
      }
      HttpResponse.ok(res, data, "Simulated payment failed");
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(`Failed to reach local provider simulator: ${err.message}`, 502);
    }
  },
  simulateApprovePlanChange: async (req: Request, res: Response) => {
    if (process.env.BIDMI_LOCAL_BILLING_FAKE_PROVIDER !== "enabled" && !isLocalTestSandbox(process.env)) {
      throw new AppError("Local plan change approval simulator is disabled", 404);
    }
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const { requestId } = req.body as { requestId?: string };
    if (!requestId) {
      throw new AppError("requestId is required", 400);
    }
    await prismaUnscoped.subscriptionPlanChangeRequest.updateMany({
      where: { id: requestId, organizationId },
      data: { status: "APPROVED" },
    });
    HttpResponse.ok(res, { approved: true, requestId }, "Simulated plan change approval recorded");
  },
  listAnnualPlanRequests: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const service = new AnnualPlanRequestService();
    const requests = await service.listOrganizationRequests(organizationId);
    HttpResponse.ok(res, requests, "Annual plan requests retrieved");
  },
  createAnnualPlanRequest: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const organizationId = requireOrganizationId(actor.organizationId);
    const { planCode, note } = req.body as { planCode: "BUSINESS" | "ENTERPRISE"; note?: string };
    const service = new AnnualPlanRequestService();
    try {
      const created = await service.createRequest({
        organizationId,
        actorUserId: actor.sub,
        planCode,
        note,
        ipAddress: req.ip,
      });
      HttpResponse.created(res, created, "Annual invoice request submitted");
    } catch (error) {
      if (error instanceof AnnualPlanRequestError) {
        throw new AppError(error.message, error.statusCode);
      }
      throw error;
    }
  },
};
