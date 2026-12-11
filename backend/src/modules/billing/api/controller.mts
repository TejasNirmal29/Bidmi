import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { pool, prismaUnscoped } from "@/lib/prisma.mts";
import HttpResponse from "@/utils/response.mts";
import { readCommercialPolicy } from "../domain/commercial-policy-runtime.mts";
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
import type { PlanChangePreviewDtoType } from "./billing.dto.mts";
import type { CoreCheckoutDtoType } from "./checkout.dto.mts";
import type { BillingPaginationQueryType, CheckoutVerificationDtoType } from "./billing.dto.mts";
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
  const operations = providerConfig.enabled
    ? new RazorpaySubscriptionOperationService(new PostgresBillingProviderOperationStore(pool), createConfiguredRazorpayProvider(providerConfig, env), providerConfig.mode)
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
    HttpResponse.ok(res, result, "Public BID MI plan catalog");
  },
  listPlans: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const sandbox = isLocalTestSandbox(process.env);
    const result = await new CustomerBillingService(undefined, process.env, manualCheckoutEnabled(), readBillingInvoiceRuntimeConfiguration(process.env).enabled, sandbox).listPlans(requireOrganizationId(actor.organizationId));
    HttpResponse.ok(res, result, "Available BID MI plans");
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
      subscriptionStatus: context?.subscription?.status ?? null,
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
      if (current.cancelAtPeriodEnd) throw new AppError("Resume the scheduled cancellation before changing plans", 409);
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
      const usageResult = await new CustomerBillingService().getUsage(organizationId);
      const overQuota: Array<[string, number, number]> = [];
      if (plan.limits.maxEmployees != null && usageResult.usage.employees > plan.limits.maxEmployees) overQuota.push(["employees", usageResult.usage.employees, plan.limits.maxEmployees]);
      if (plan.limits.maxSuperAdmins != null && usageResult.usage.superAdmins > plan.limits.maxSuperAdmins) overQuota.push(["super admins", usageResult.usage.superAdmins, plan.limits.maxSuperAdmins]);
      if (plan.limits.maxVendors != null && usageResult.usage.vendors > plan.limits.maxVendors) overQuota.push(["vendors", usageResult.usage.vendors, plan.limits.maxVendors]);
      const rank: Record<string, number> = { BASIC: 1, BUSINESS: 2, ENTERPRISE: 3 };
      const isDowngrade = (rank[plan.code] ?? 0) < (rank[current.planCode ?? ""] ?? 0) ||
        (plan.code === current.planCode && input.interval !== current.interval);
      if (isDowngrade && overQuota.length) throw new AppError(`Current usage exceeds target plan limits: ${overQuota.map(([name, used, limit]) => `${name} ${used}/${limit}`).join(", ")}`, 409);
      const providerConfig = readRazorpayConfig(process.env);
      if (!providerConfig.enabled) throw new AppError("Razorpay is unavailable", 503);
      const provider = createConfiguredRazorpayProvider(providerConfig);
      if (!provider.updateSubscription) throw new AppError("Razorpay plan updates are unavailable", 503);
      const operation = await new RazorpaySubscriptionOperationService(
        new PostgresBillingProviderOperationStore(pool), provider, providerConfig.mode,
      ).updateSubscription({
        organizationId,
        subscriptionId: current.providerSubscriptionId,
        planId: price.razorpayPlanId,
        scheduleChangeAt: timing,
        idempotencyKey: req.get("Idempotency-Key")!.trim(),
      });
      const snapshot = operation.snapshot;
      if (snapshot.subscriptionId !== current.providerSubscriptionId || snapshot.status.toLowerCase() !== "active") throw new AppError("Razorpay did not confirm the subscription change", 502);
      if (!snapshot.hasScheduledChanges) throw new AppError("Razorpay did not confirm the scheduled plan change", 502);
      const targetPriceId = price.planPriceId;
      const effectiveAt = snapshot.changeScheduledAt ?? current.currentPeriodEnd;
      if (!effectiveAt) throw new AppError("A verified effective date is unavailable for this plan change", 409);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const locked = await client.query<{ id: string; status: string; cancelAtPeriodEnd: boolean; providerSubscriptionId: string | null; planPriceId: string }>(`
          SELECT id,status::text,"cancelAtPeriodEnd","razorpaySubscriptionId" AS "providerSubscriptionId","planPriceId"
          FROM organization_subscriptions WHERE id=$1 AND "organizationId"=$2 FOR UPDATE
        `, [current.id, organizationId]);
        const row = locked.rows[0];
        if (!row || row.providerSubscriptionId !== current.providerSubscriptionId || row.cancelAtPeriodEnd || !["ACTIVE", "PAST_DUE"].includes(row.status)) {
          throw new AppError("Subscription changed while the plan update was being confirmed. Refresh Billing before retrying.", 409);
        }
        const historyKey = `provider-plan-change:${operation.operationId}`;
        const update = await client.query(`UPDATE organization_subscriptions SET "scheduledPlanPriceId"=$3,"scheduledPlanEffectiveAt"=$4,version=version+1,"updatedAt"=now() WHERE id=$1 AND "organizationId"=$2`, [current.id, organizationId, targetPriceId, effectiveAt]);
        if (update.rowCount !== 1) throw new AppError("BidMI could not save the confirmed subscription plan change", 409);
        await client.query(`INSERT INTO subscription_history (id,"subscriptionId","idempotencyKey","fromStatus","toStatus",source,reason,metadata,"occurredAt")
          VALUES ($1,$2,$3,$4::"BillingSubscriptionStatus",$4::"BillingSubscriptionStatus",'CUSTOMER_REQUEST',$5,$6::jsonb,now())
          ON CONFLICT ("subscriptionId","idempotencyKey") DO NOTHING`, [randomUUID(), current.id, historyKey, row.status,
          "Razorpay confirmed buyer plan change for period end",
          JSON.stringify({ operationId: operation.operationId, targetPlanCode: plan.code, interval: input.interval, targetPriceId, effectiveAt: effectiveAt.toISOString(), timing })]);
        await client.query(`INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
          VALUES ($1,$2,$3,'OrganizationSubscription',$4,$5::jsonb,now())`, [randomUUID(), organizationId,
          "BILLING_PLAN_CHANGE_SCHEDULED", current.id,
          JSON.stringify({ operationId: operation.operationId, targetPlanCode: plan.code, interval: input.interval, effectiveAt: effectiveAt.toISOString() })]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
      HttpResponse.ok(res, { status: "SCHEDULED", timing, planCode: plan.code, interval: input.interval, amountMinor: price.amountMinor, currency: price.currency, effectiveAt: effectiveAt.toISOString(), operationId: operation.operationId, replayed: operation.replayed }, "Razorpay confirmed subscription change");
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw error;
    }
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
      const policy = configuredPolicy();
      const service = new TrialEnrollmentService(
        new PostgresTrialEnrollmentRepository(pool),
        policy,
        process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED === "true",
        process.env.BILLING_TRIAL_CATALOG_ENABLED === "true",
      );
      const result = await service.enroll({
        ...req.body as TrialEnrollmentDtoType,
        organizationId: requireOrganizationId(actor.organizationId),
        actorUserId: actor.sub,
        idempotencyKey: req.get("Idempotency-Key") ?? "",
      });
      HttpResponse.ok(res, result, "Approved trial enrollment recorded");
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
};
