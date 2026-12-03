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
import { isLocalTestAnnualCheckoutEnabled, isLocalTestEnterpriseCheckoutEnabled, isLocalTestSandbox } from "../domain/test-sandbox-policy.mts";
import { getAutomaticUpgradeAvailability } from "../services/automatic-upgrade-preparation.mts";
import { BuyerUpgradeDemonstrationService, BuyerUpgradePreparationError, isUpgradeDemonstrationApiEnabled } from "../services/buyer-upgrade-demonstration.service.mts";
import { createRazorpayAdapterMockProvider, createRazorpayReplacementUpgradeCoordinator, isRazorpayAdapterMockExecutionConfigured, isRazorpayReplacementUpgradeEnabled } from "../providers/razorpay/razorpay-replacement-upgrade-runtime.mts";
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
  const approved = isRazorpayTestMode(env) && env.BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED === "true" &&
    env.BILLING_RAZORPAY_TEST_APPROVED === "true" && Boolean(env.BILLING_RAZORPAY_TEST_APPROVAL_REF?.trim()) &&
    providerConfig.enabled && providerConfig.mode === "razorpay_test";
  return new SubscriptionCancellationService(new PostgresSubscriptionCancellationRepository(pool), operations, configuredPolicy(), approved);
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
    isLocalTestEnterpriseCheckoutEnabled(env),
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
        { ...(req.body as { destinationPlanCode: "BUSINESS" }), idempotencyKey: req.get("Idempotency-Key") ?? "" },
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
    // This is advisory UI availability only. Reuse the exact dedicated mock
    // execution policy and the same live PostgreSQL identity assertion used by
    // the execution service; never contact the provider from this GET route.
    if (actor.actorType === "BUYER" && actor.buyerPermission === "PROCUREMENT_ADMIN" &&
        (evaluateExternalTestExperimentGates(process.env).enabled || isRazorpayAdapterMockExecutionConfigured(process.env))) {
      try {
        await new SyntheticUpgradeVerticalSliceService(pool, true).assertDisposableDatabase();
        razorpayMockUpgradeAvailable = true;
      } catch {
        razorpayMockUpgradeAvailable = false;
      }
    }
    HttpResponse.ok(res, { ...getAutomaticUpgradeAvailability(), demonstrationPreparationAvailable: isUpgradeDemonstrationApiEnabled(), razorpayMockUpgradeAvailable }, "Automatic upgrade availability");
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
      policy: configuredPolicy(),
    });
    HttpResponse.ok(res, result, "Read-only Core plan-change preview");
  },
  requestPlanChange: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    try {
      const result = await new PlanChangeRequestService().request({
        organizationId: requireOrganizationId(actor.organizationId),
        actorUserId: actor.sub,
        ...(req.body as PlanChangePreviewDtoType),
        idempotencyKey: req.get("Idempotency-Key") ?? "",
        policy: configuredPolicy(),
      });
      HttpResponse.created(res, result, "Plan change request recorded for review; no provider or entitlement change was made");
    } catch (error) {
      if (error instanceof PlanChangeRequestError) throw new AppError(error.message, error.statusCode);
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
