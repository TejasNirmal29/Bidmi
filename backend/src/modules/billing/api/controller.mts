import type { Request, Response } from "express";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { pool } from "@/lib/prisma.mts";
import HttpResponse from "@/utils/response.mts";
import { readCommercialPolicy } from "../domain/commercial-policy-runtime.mts";
import { PrismaBillingRepository } from "../repositories/billing.repository.mts";
import { CoreCheckoutError, CoreCheckoutService } from "../services/core-checkout.service.mts";
import { PostgresBillingProviderOperationStore } from "../providers/razorpay/provider-operation-store.mts";
import { isRazorpayTestMode, readRazorpayConfig } from "../providers/razorpay/config.mts";
import { createConfiguredRazorpayProvider, localBillingFakeProviderEnabled } from "../providers/razorpay/local-fake-provider-runtime.mts";
import { RazorpaySubscriptionOperationService } from "../providers/razorpay/provider-operation-service.mts";
import { PostgresCheckoutVerificationRepository } from "../repositories/checkout-verification.repository.mts";
import { CheckoutVerificationError, CheckoutVerificationService } from "../services/checkout-verification.service.mts";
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
import { isLocalTestSandbox } from "../domain/test-sandbox-policy.mts";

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
    },
    env.BILLING_ENTITLEMENT_BRIDGE_ENABLED === "true" && entitlementActivationPolicyBlockers(policy).length === 0,
    manualCheckoutEnabled(),
    readBillingInvoiceRuntimeConfiguration(env).enabled,
    localTestSandbox,
  );
}

export const billingController = {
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
      // Browser checkout verification can persist provider evidence, but in
      // the local sandbox only a separately signed webhook may activate access.
      const activationBridge = sandbox ? undefined : new EntitlementActivationBridgeService(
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
        !sandbox,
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
    HttpResponse.ok(res, { available: false, pendingChange, latestChange, subscriptionId: subscription?.subscription?.id ?? null,
      blockers: ["Requests are recorded for review only; no provider update or entitlement change is performed"] }, "Core pending plan change");
  },
  withdrawPendingPlanChange: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const requestId = ((req.parsedParams ?? req.params) as { requestId: string }).requestId;
    try {
      const result = await new PlanChangeRequestService().withdraw(requireOrganizationId(actor.organizationId), requestId);
      HttpResponse.ok(res, result, "Plan change request withdrawn; subscription and entitlements remain unchanged");
    } catch (error) {
      if (error instanceof PlanChangeRequestError) throw new AppError(error.message, error.statusCode);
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
        process.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED === "true",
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
};
