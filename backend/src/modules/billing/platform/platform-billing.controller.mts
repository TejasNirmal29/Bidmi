import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { prismaUnscoped, pool } from "@/lib/prisma.mts";
import HttpResponse from "@/utils/response.mts";
import { PENDING_COMMERCIAL_POLICY, cancellationPolicyBlockers, commercialPolicyBlockers, entitlementActivationPolicyBlockers, planChangePolicyBlockers, renewalPolicyBlockers } from "../domain/commercial-policy.mts";
import { REQUIRED_PLAN_MAPPINGS } from "../domain/required-plan-mappings.mts";
import { readCommercialPolicy } from "../domain/commercial-policy-runtime.mts";
import { readRazorpayConfig } from "../providers/razorpay/config.mts";
import { RazorpayHttpProvider } from "../providers/razorpay/razorpay-provider.mts";
import { BillingReconciliationService } from "../services/billing-reconciliation.service.mts";
import { PlanChangeReviewError, PlanChangeReviewService } from "../services/plan-change-review.mts";
import { testCheckoutConfiguration, writeTestCheckoutControl } from "./test-checkout-control.mts";
import { PlatformBillingRepository } from "./platform-billing.repository.mts";
import type { PlatformBillingListQueryType, PlatformBillingReconciliationDtoType } from "./platform-billing.dto.mts";
import { PostgresBillingInvoiceReconciliationRepository } from "../repositories/billing-invoice-reconciliation.repository.mts";
import { readBillingInvoiceRuntimeConfiguration } from "../services/billing-invoice-runtime.mts";
import { sha256InvoiceDocument } from "../services/billing-invoice-issuance.service.mts";
import { PrivateInvoiceDocumentStore } from "../services/private-invoice-document-store.mts";
import { assertReadOnlyVerificationRuntime, verifySixPlansReadOnly } from "./razorpay-test-plan-verification.mts";
import { BillingWebhookReplayError, PostgresBillingWebhookProcessor } from "../services/durable-webhook-processor.mts";

const repository = new PlatformBillingRepository(pool);

function policyOrPending() {
  try { return readCommercialPolicy(process.env); } catch { return PENDING_COMMERCIAL_POLICY; }
}

function readinessProvider() {
  try {
    const config = readRazorpayConfig(process.env);
    return {
      testModeSelected: config.mode === "razorpay_test",
      testCredentialsConfigured: config.mode === "razorpay_test" && config.enabled,
      testApprovalConfigured: process.env.BILLING_RAZORPAY_TEST_APPROVED === "true" && Boolean(process.env.BILLING_RAZORPAY_TEST_APPROVAL_REF?.trim()),
      testCheckoutEnabled: process.env.BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED === "true",
      webhookConfigured: config.webhookSecrets.length > 0,
    };
  } catch {
    return { testModeSelected: false, testCredentialsConfigured: false, testApprovalConfigured: false, testCheckoutEnabled: false, webhookConfigured: false };
  }
}

export const platformBillingController = {
  summary: async (_req: Request, res: Response) => {
    HttpResponse.ok(res, await repository.getSummary(), "Core billing operations summary");
  },
  readiness: async (_req: Request, res: Response) => {
    const policy = policyOrPending();
    const provider = readinessProvider();
    const invoiceRuntime = readBillingInvoiceRuntimeConfiguration();
    const [counts, organizationCounts, invoiceJobs] = await Promise.all([
      pool.query(`SELECT count(*) FILTER (WHERE pp."isApproved" AND pp."amountMinor" IS NOT NULL AND pp."effectiveFrom"<=now() AND (pp."effectiveUntil" IS NULL OR pp."effectiveUntil">now()))::int AS "approvedCurrentPrices",
        count(*) FILTER (WHERE pp."isApproved" AND pp."razorpayPlanId" IS NULL)::int AS "approvedPricesMissingProviderPlan"
        FROM plan_prices pp`),
      pool.query(`SELECT count(*) FILTER (WHERE o."deletedAt" IS NULL AND o.status='ACTIVE' AND bc."razorpayCustomerId" IS NULL)::int AS "organizationsWithoutProviderCustomer",
        count(*) FILTER (WHERE o."deletedAt" IS NULL AND o.status='ACTIVE' AND s.id IS NULL)::int AS "organizationsWithoutCoreSubscription"
        FROM organizations o LEFT JOIN billing_customers bc ON bc."organizationId"=o.id
        LEFT JOIN LATERAL (SELECT id FROM organization_subscriptions sub WHERE sub."organizationId"=o.id LIMIT 1) s ON true`),
      pool.query(`SELECT count(*) FILTER (WHERE status IN ('PENDING','RETRY','PROCESSING'))::int AS pending,
        count(*) FILTER (WHERE status='POLICY_BLOCKED')::int AS "policyBlocked",
        count(*) FILTER (WHERE status='ISSUED')::int AS issued FROM billing_invoice_reconciliation_jobs`),
    ]);
    const commercialBlockers = commercialPolicyBlockers(policy);
    const entitlementBlockers = entitlementActivationPolicyBlockers(policy);
    if (process.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED !== "true") entitlementBlockers.push("BILLING_ENTITLEMENT_BRIDGE_ENABLED is not true");
    const providerBlockers = [
      ...(!provider.testModeSelected ? ["Razorpay test mode is not selected"] : []),
      ...(!provider.testCredentialsConfigured ? ["Razorpay test credentials are unavailable"] : []),
      ...(!provider.testApprovalConfigured ? ["Razorpay test-mode approval reference is unavailable"] : []),
      ...(!provider.testCheckoutEnabled ? ["Razorpay test checkout is disabled"] : []),
      ...(!provider.webhookConfigured ? ["Razorpay webhook secret is not configured"] : []),
    ];
    HttpResponse.ok(res, {
      prices: {
        approvedCurrentCount: counts.rows[0]?.approvedCurrentPrices ?? 0,
        approvedMissingProviderPlanCount: counts.rows[0]?.approvedPricesMissingProviderPlan ?? 0,
        blockers: (counts.rows[0]?.approvedCurrentPrices ?? 0) === 0 ? ["No approved current prices are configured"] : [],
      },
      customers: { organizationsWithoutProviderCustomer: organizationCounts.rows[0]?.organizationsWithoutProviderCustomer ?? 0 },
      provider: { ...provider, blockers: providerBlockers },
      invoiceIssuance: {
        enabled: invoiceRuntime.enabled,
        blockers: invoiceRuntime.blockers,
        jobs: invoiceJobs.rows[0] ?? { pending: 0, policyBlocked: 0, issued: 0 },
      },
      approvals: {
        checkout: policy.checkoutEnabled && commercialBlockers.length === 0 && entitlementBlockers.length === 0 && providerBlockers.length === 0,
        checkoutBlockers: [...commercialBlockers, ...entitlementBlockers],
        cancellationBlockers: cancellationPolicyBlockers(policy),
        renewalBlockers: renewalPolicyBlockers(policy),
        planChangeBlockers: planChangePolicyBlockers(policy),
        entitlementBridgeEnabled: entitlementBlockers.length === 0,
        entitlementBridgeBlockers: entitlementBlockers,
        legacyMappingApproved: policy.legacyOrganizationMapping.approved && Boolean(policy.legacyOrganizationMapping.decisionRef),
        missingApprovalReferences: (["intervals", "trial", "renewal", "cancellation", "tax", "invoice", "planChanges", "entitlementActivation", "legacyOrganizationMapping"] as const)
          .filter((key) => !policy[key].approved || !policy[key].decisionRef),
      },
      legacyOrganizations: { withoutCoreSubscription: organizationCounts.rows[0]?.organizationsWithoutCoreSubscription ?? 0 },
      migrationReadiness: {
        status: "UNVERIFIED",
        blockers: ["Per-environment _prisma_migrations status, affected data, dependent objects, and verified backup/restore must be reviewed before shared deployment.", "The historical Procurement migration 20261019130000_bidmi_owned_procurement is destructive and its shared-environment deployment status is unknown."],
      },
    }, "Non-sensitive Core billing readiness");
  },
  testModeStatus: async (_req: Request, res: Response) => {
    const { verificationFingerprint: _verificationFingerprint, ...status } = await testCheckoutConfiguration(pool);
    HttpResponse.ok(res, status, "Razorpay Test Mode status; no provider request was made");
  },
  testModeMappings: async (_req: Request, res: Response) => {
    const status = await testCheckoutConfiguration(pool);
    HttpResponse.ok(res, { environment: status.environment, mappings: status.mappings, blockers: status.blockers }, "Local approved plan mapping verification; no provider request was made");
  },
  verifyTestProvider: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const { confirmation } = req.body as { confirmation: string };
    const env = process.env;
    const scope = env.BILLING_CONTROL_ENVIRONMENT?.trim().toLowerCase();
    if (confirmation !== "VERIFY RAZORPAY TEST CONNECTION" || env.BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED !== "true" ||
      !env.BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF?.trim() || env.BILLING_LIVE_MODE_AUTHORIZED === "true") {
      throw new AppError("Independent Razorpay verification requires the separate external Test Mode authorization, approval reference, and exact operator confirmation", 409);
    }
    try { assertReadOnlyVerificationRuntime(env); }
    catch (error) { throw new AppError(error instanceof Error ? error.message : "Read-only Test Mode provider verification is unavailable", 409); }
    const status = await testCheckoutConfiguration(pool);
    if (!scope || status.provider.mode !== "razorpay_test" || !status.provider.credentialsConfigured || !status.mappings.every((mapping) => mapping.valid)) {
      throw new AppError("Provider verification is unavailable until Test Mode credentials and all six approved local mappings are valid", 409);
    }
    const policy = policyOrPending();
    const requiredVariants = REQUIRED_PLAN_MAPPINGS;
      if (policy.prices.length !== requiredVariants.length) throw new AppError("Commercial policy must contain exactly six plan mappings", 409);
    const policyPrices = requiredVariants.map((variant) => {
        const matches = policy.prices.filter((price) => price.planCode === variant.planCode && price.interval === variant.interval);
        return matches.length === 1 && matches[0]!.approved && matches[0]!.approvalRef ? matches[0] : undefined;
    });
    if (policyPrices.some((price) => !price)) throw new AppError("Six approved local price mappings are required before provider verification", 409);
      const providerPlanIds = policyPrices.map((price) => price!.razorpayPlanId);
      if (providerPlanIds.some((id) => !/^plan_[A-Za-z0-9_-]+$/.test(id)) || new Set(providerPlanIds).size !== requiredVariants.length) {
        throw new AppError("Each approved mapping must have a unique, valid Razorpay Plan ID", 409);
      }
    const config = readRazorpayConfig(env);
    const provider = new RazorpayHttpProvider(config);
    try { await verifySixPlansReadOnly(provider, policy); }
    catch (error) { throw new AppError(error instanceof Error ? error.message : "Razorpay plan verification failed", 409); }
    await prismaUnscoped.auditLog.create({ data: {
      action: "PlatformBilling.RazorpayTestProviderVerified",
      entityType: "RazorpayTestProviderVerification",
      entityId: scope,
      performedByUserId: actor.sub,
      description: "Operator verified Razorpay Test Mode credentials and all six approved plan mappings against the provider",
      changePayload: { verified: true, verifiedVariants: requiredVariants.map((variant) => variant.key), environment: scope, approvalRef: env.BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF, verificationFingerprint: status.verificationFingerprint },
      ipAddress: req.ip,
      userAgent: req.get("user-agent")?.slice(0, 500),
    } });
    const { verificationFingerprint: _verificationFingerprint, ...verifiedStatus } = await testCheckoutConfiguration(pool);
    HttpResponse.ok(res, verifiedStatus, "Razorpay Test Mode provider verification completed");
  },
  enableTestCheckout: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const { confirmation } = req.body as { confirmation: string };
    if (confirmation !== "ENABLE RAZORPAY TEST CHECKOUT") throw new AppError("Exact operator confirmation is required", 400);
    const status = await testCheckoutConfiguration(pool);
    if (!status.enableAllowed) throw new AppError(`Test checkout remains disabled: ${status.blockers.join("; ")}`, 409);
    const approvalRef = process.env.BILLING_RAZORPAY_TEST_ACTIVATION_APPROVAL_REF?.trim();
    if (!approvalRef) throw new AppError("Approved Test Mode commercial reference is missing", 409);
    const state = await writeTestCheckoutControl({ database: pool, enabled: true, approvalRef, operatorId: actor.sub, ipAddress: req.ip, userAgent: req.get("user-agent") });
    HttpResponse.ok(res, { ...state, enableAllowed: true, blockers: [] }, "Test Mode checkout enabled for this deployment environment");
  },
  disableTestCheckout: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const { confirmation } = req.body as { confirmation: string };
    if (confirmation !== "DISABLE RAZORPAY TEST CHECKOUT") throw new AppError("Exact operator confirmation is required", 400);
    const state = await writeTestCheckoutControl({ database: pool, enabled: false, operatorId: actor.sub, ipAddress: req.ip, userAgent: req.get("user-agent") });
    HttpResponse.ok(res, state, "New Test Mode checkout disabled; existing subscriptions and webhook reconciliation remain available");
  },
  organizations: async (req: Request, res: Response) => HttpResponse.ok(res, await repository.listOrganizations(req.parsedQuery as PlatformBillingListQueryType), "Billing organization mappings"),
  subscriptions: async (req: Request, res: Response) => HttpResponse.ok(res, await repository.listSubscriptions(req.parsedQuery as PlatformBillingListQueryType), "Core subscriptions"),
  subscriptionDetail: async (req: Request, res: Response) => {
    const detail = await repository.getSubscriptionDetail(req.params.subscriptionId as string);
    if (!detail) return HttpResponse.notFound(res, "Core subscription was not found");
    return HttpResponse.ok(res, detail, "Core subscription operations detail");
  },
  operations: async (req: Request, res: Response) => HttpResponse.ok(res, await repository.listOperations(req.parsedQuery as PlatformBillingListQueryType), "Provider operation ledger"),
  operationDetail: async (req: Request, res: Response) => {
    const detail = await repository.getOperationDetail(req.params.operationId as string);
    if (!detail) return HttpResponse.notFound(res, "Core provider operation was not found");
    return HttpResponse.ok(res, detail, "Core provider operation review");
  },
  payments: async (req: Request, res: Response) => HttpResponse.ok(res, await repository.listPayments(req.parsedQuery as PlatformBillingListQueryType), "Core payment transactions"),
  downloadInvoice: async (req: Request, res: Response) => {
    const invoiceId = ((req.parsedParams ?? req.params) as { invoiceId: string }).invoiceId;
    const invoice = await repository.findIssuedInvoiceDocument(invoiceId);
    if (!invoice) throw new AppError("Issued invoice document was not found", 404);
    const storageDirectory = process.env.BILLING_INVOICE_STORAGE_DIR;
    if (!storageDirectory?.trim()) throw new AppError("Invoice document storage is not configured", 503);
    let document: Buffer;
    try { document = await new PrivateInvoiceDocumentStore(storageDirectory).read(invoice.documentStorageKey); }
    catch { throw new AppError("Issued invoice document is unavailable", 503); }
    if (sha256InvoiceDocument(document) !== invoice.documentSha256) {
      throw new AppError("Issued invoice document failed integrity verification", 503);
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(`invoice-${invoice.invoiceNumber}.pdf`)}`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(document);
  },
  planChangeRequests: async (req: Request, res: Response) => HttpResponse.ok(res, await repository.listPlanChangeRequests(req.parsedQuery as PlatformBillingListQueryType), "Plan change requests for review"),
  decidePlanChangeRequest: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const requestId = req.params.requestId as string;
    const input = req.body as { decision: "APPROVED" | "REJECTED"; reason: string };
    try {
      const result = await new PlanChangeReviewService().decide({
        requestId, actorUserId: actor.sub, ...input, policy: policyOrPending(),
      });
      return HttpResponse.ok(res, result, "Plan change request review decision recorded; no provider or entitlement change was made");
    } catch (error) {
      if (error instanceof PlanChangeReviewError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
  webhooks: async (req: Request, res: Response) => HttpResponse.ok(res, await repository.listWebhooks(req.parsedQuery as PlatformBillingListQueryType), "Webhook processing status"),
  requeueHistoricalCancellation: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const { eventId } = req.parsedParams as { eventId: string };
    const { reason } = req.body as { reason: string };
    try {
      const result = await new PostgresBillingWebhookProcessor(pool).requeueHistoricalSourceCancellation({
        eventId, actorUserId: actor.sub, reason,
      });
      return HttpResponse.ok(res, result, "Historical cancellation event requeued for normal signature, provider-state and attribution processing");
    } catch (error) {
      if (error instanceof BillingWebhookReplayError) throw new AppError(error.code, error.statusCode);
      throw error;
    }
  },
  invoiceReconciliation: async (req: Request, res: Response) => {
    const input = req.parsedQuery as PlatformBillingListQueryType;
    const result = await new PostgresBillingInvoiceReconciliationRepository(pool).listRecent(input.limit);
    HttpResponse.ok(res, result, "Subscription invoice reconciliation status");
  },
  retryInvoiceReconciliation: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const { jobId } = req.parsedParams as { jobId: string };
    const { reason } = req.body as { reason: string };
    const requeued = await new PostgresBillingInvoiceReconciliationRepository(pool).requeuePolicyBlocked(jobId);
    if (!requeued) throw new AppError("Policy-blocked invoice reconciliation job was not found", 404);
    await prismaUnscoped.auditLog.create({ data: {
      action: "PlatformBilling.InvoiceReconciliationRetried",
      entityType: "BillingInvoiceReconciliationJob",
      entityId: jobId,
      performedByUserId: actor.sub,
      description: "Platform billing administrator requeued a policy-blocked invoice reconciliation after external policy review",
      changePayload: { reason: reason.trim() },
      ipAddress: req.ip,
      userAgent: req.get("user-agent")?.slice(0, 500),
    } });
    HttpResponse.ok(res, { jobId, status: "RETRY" }, "Invoice reconciliation requeued");
  },
  reconciliationRuns: async (req: Request, res: Response) => HttpResponse.ok(res, await repository.listReconciliationRuns(req.parsedQuery as PlatformBillingListQueryType), "Billing reconciliation runs"),
  audit: async (req: Request, res: Response) => HttpResponse.ok(res, await repository.listAudit(req.parsedQuery as PlatformBillingListQueryType), "Core billing audit events"),
  reconcile: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const input = req.body as PlatformBillingReconciliationDtoType;
    let config: ReturnType<typeof readRazorpayConfig>;
    try { config = readRazorpayConfig(process.env); } catch {
      res.status(409).json({ success: false, message: "Manual provider reconciliation requires approved Razorpay test mode and configured test credentials" });
      return;
    }
    const testGate = process.env.BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED === "true" && process.env.BILLING_RAZORPAY_TEST_APPROVED === "true" && Boolean(process.env.BILLING_RAZORPAY_TEST_APPROVAL_REF?.trim());
    if (config.mode !== "razorpay_test" || !config.enabled || !testGate) {
      res.status(409).json({ success: false, message: "Manual provider reconciliation requires approved Razorpay test mode and configured test credentials" });
      return;
    }
    const requestId = randomUUID();
    await prismaUnscoped.auditLog.create({ data: {
      action: "PlatformBilling.ReconciliationRequested",
      entityType: "BillingReconciliationRun",
      entityId: requestId,
      performedByUserId: actor.sub,
      description: "Platform administrator requested bounded Razorpay test-mode billing reconciliation",
      changePayload: { reason: input.reason, limit: input.limit, providerMode: "RAZORPAY_TEST" },
      ipAddress: req.ip,
      userAgent: req.get("user-agent")?.slice(0, 500),
    } });
    const service = new BillingReconciliationService(pool, new RazorpayHttpProvider(config), "RAZORPAY_TEST", "BIDMI_CORE");
    const result = await service.runOnce(input.limit);
    await prismaUnscoped.auditLog.create({ data: {
      action: "PlatformBilling.ReconciliationCompleted",
      entityType: "BillingReconciliationRun",
      entityId: result.runId,
      performedByUserId: actor.sub,
      description: "Bounded Razorpay test-mode billing reconciliation completed",
      changePayload: { requestId, reason: input.reason, scannedCount: result.scannedCount, mismatchCount: result.mismatchCount, failureCount: result.failureCount },
      ipAddress: req.ip,
      userAgent: req.get("user-agent")?.slice(0, 500),
    } });
    return HttpResponse.ok(res, { ...result, providerMode: "RAZORPAY_TEST" }, "Manual billing reconciliation completed");
  },
};
