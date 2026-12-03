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
import { TrialEnrollmentError, TrialEnrollmentService } from "../services/trial-enrollment.service.mts";
import { PostgresTrialEnrollmentRepository } from "../repositories/trial-enrollment.repository.mts";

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
  trials: async (req: Request, res: Response) => {
    const query = req.parsedQuery as PlatformBillingListQueryType;
    const search = query.search?.trim() ? `%${query.search.trim()}%` : null;
    const status = query.status?.trim().toUpperCase() || null;
    const policy = policyOrPending();
    const policyReady = process.env.BILLING_TRIAL_CATALOG_ENABLED === "true" && process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED === "true" &&
      policy.trial.approved && Boolean(policy.trial.decisionRef && policy.trial.policyVersion) && policy.trial.enabled === true &&
      policy.trial.durationDays === 30 && policy.trial.perOrganizationLimit === 1 && policy.trial.paymentMethodRequired === false && policy.trial.postExpiryBehavior === "SUSPEND" &&
      policy.entitlementActivation.approved && Boolean(policy.entitlementActivation.decisionRef) && policy.entitlementActivation.enabled === true &&
      policy.trialCatalog.approved && Boolean(policy.trialCatalog.decisionRef && policy.trialCatalog.decouplingDecisionRef && policy.trialCatalog.code && policy.trialCatalog.version) &&
      policy.trialCatalog.enabled === true && policy.trialCatalog.planCode === "BASIC" && policy.trialCatalog.decoupledFromPaidPricing === true;
    const activeCatalog = policyReady ? await pool.query(`SELECT 1 FROM trial_catalog_entries tc JOIN plans p ON p.id=tc."planId"
      WHERE tc.code=$1 AND tc.version=$2 AND p.code='BASIC' AND tc.enabled=true AND tc."durationDays"=30 AND tc."perOrganizationLimit"=1
        AND tc."paymentMethodRequired"=false AND tc."postExpiryBehavior"='SUSPEND' AND tc."policyVersion"=$3
        AND tc."trialDecisionRef"=$4 AND tc."entitlementDecisionRef"=$5 AND tc."catalogDecisionRef"=$6 AND tc."decouplingDecisionRef"=$7
        AND tc."effectiveFrom"<=now() AND (tc."effectiveUntil" IS NULL OR tc."effectiveUntil">now()) LIMIT 1`,
      [policy.trialCatalog.code, policy.trialCatalog.version, policy.trial.policyVersion, policy.trial.decisionRef,
        policy.entitlementActivation.decisionRef, policy.trialCatalog.decisionRef, policy.trialCatalog.decouplingDecisionRef]) : { rowCount: 0 };
    const recoveryReady = policyReady && Boolean(activeCatalog.rowCount);
    const recoveryBlocker = recoveryReady ? null : "Recovery requires an enabled, approved 30-day Basic trial policy and its matching active catalog entry.";
    const values = [search, status, query.limit, query.offset, recoveryReady, recoveryBlocker];
    const result = await pool.query(`
      WITH latest_sub AS (
        SELECT DISTINCT ON (s."organizationId") s."organizationId",s.id,s.status::text AS status,s."currentPeriodStart",s."trialEndsAt",s."trialCatalogEntryId",p.code AS "planCode",tc.code AS "trialCode",tc.version AS "trialVersion",tc."policyVersion"
        FROM organization_subscriptions s
        LEFT JOIN trial_catalog_entries tc ON tc.id=s."trialCatalogEntryId"
        LEFT JOIN plan_prices pp ON pp.id=s."planPriceId"
        LEFT JOIN plans p ON p.id=coalesce(pp."planId",tc."planId")
        ORDER BY s."organizationId",s."createdAt" DESC,s.id DESC
      ), trial_counts AS (
        SELECT s."organizationId",count(*)::int AS count FROM organization_subscriptions s WHERE s."trialEndsAt" IS NOT NULL GROUP BY s."organizationId"
      ), failures AS (
        SELECT DISTINCT ON (a."organizationId") a."organizationId",a.details,a."occurredAt"
        FROM billing_audit_logs a WHERE a.action='TRIAL_ACTIVATION_UNAVAILABLE'
        ORDER BY a."organizationId",a."occurredAt" DESC,a.id DESC
      ), rows AS (
        SELECT o.id AS "organizationId",o.name AS "organizationName",o.slug,o.status::text AS "organizationStatus",o."createdAt" AS "organizationCreatedAt",
          cr."createdAt" AS "registeredAt",cr."verifiedAt",ls.id AS "subscriptionId",ls.status AS "subscriptionStatus",ls."planCode",ls."currentPeriodStart" AS "trialStartedAt",ls."trialEndsAt",
          ls."trialCode",ls."trialVersion",ls."policyVersion",coalesce(tc.count,0) AS "previousTrialCount",f.details AS "activationFailure",f."occurredAt" AS "activationFailureAt",
          CASE WHEN o.status<>'ACTIVE' OR o."deletedAt" IS NOT NULL THEN 'INELIGIBLE'
            WHEN ls.status IN ('ACTIVE','PAST_DUE','SCHEDULED_CANCELLATION') AND ls."trialEndsAt" IS NULL THEN 'PAID'
            WHEN ls.status='TRIALING' AND ls."trialEndsAt">now() THEN 'ACTIVE'
            WHEN ls."trialEndsAt" IS NOT NULL AND ls."trialEndsAt"<=now() THEN 'EXPIRED'
            WHEN f.details IS NOT NULL THEN 'ACTIVATION_FAILURE'
            WHEN ls.id IS NOT NULL THEN 'INELIGIBLE'
            WHEN cr."verifiedAt" IS NULL OR cr."consumedAt" IS NULL THEN 'INELIGIBLE'
            WHEN EXISTS (SELECT 1 FROM payment_transactions pt WHERE pt."organizationId"=o.id) OR EXISTS (SELECT 1 FROM iravya_procurement_subscriptions ips WHERE ips."organizationId"=o.id) OR coalesce(tc.count,0)>0 THEN 'INELIGIBLE'
            WHEN current.code='ONBOARDING_PENDING' AND current."isInternal" AND o."billingEnforced" THEN 'ELIGIBLE_MISSING_TRIAL'
            ELSE 'INELIGIBLE' END AS "trialManagementStatus",
          (o.status='ACTIVE' AND o."deletedAt" IS NULL AND o."billingEnforced"=true AND current.code='ONBOARDING_PENDING' AND current."isInternal"=true AND $5::boolean
            AND cr."verifiedAt" IS NOT NULL AND cr."consumedAt" IS NOT NULL AND ls.id IS NULL AND coalesce(tc.count,0)=0
            AND EXISTS (SELECT 1 FROM billing_customers bc WHERE bc."organizationId"=o.id)
            AND NOT EXISTS (SELECT 1 FROM payment_transactions pt WHERE pt."organizationId"=o.id)
            AND NOT EXISTS (SELECT 1 FROM iravya_procurement_subscriptions ips WHERE ips."organizationId"=o.id)) AS "recoveryEligible",
          CASE WHEN f.details IS NOT NULL THEN f.details->>'reason' ELSE $6::text END AS "recoveryBlocker"
        FROM organizations o JOIN plans current ON current.id=o."planId"
        LEFT JOIN customer_registrations cr ON cr."organizationSlug"=o.slug AND cr."verifiedAt" IS NOT NULL AND cr."consumedAt" IS NOT NULL
        LEFT JOIN latest_sub ls ON ls."organizationId"=o.id LEFT JOIN trial_counts tc ON tc."organizationId"=o.id LEFT JOIN failures f ON f."organizationId"=o.id
      )
      SELECT rows.*,(SELECT count(*)::int FROM rows WHERE ($1::text IS NULL OR "organizationName" ILIKE $1 OR slug ILIKE $1) AND ($2::text IS NULL OR "trialManagementStatus"=$2)) AS total
      FROM rows WHERE ($1::text IS NULL OR "organizationName" ILIKE $1 OR slug ILIKE $1) AND ($2::text IS NULL OR "trialManagementStatus"=$2)
      ORDER BY CASE "trialManagementStatus" WHEN 'ACTIVATION_FAILURE' THEN 0 WHEN 'ELIGIBLE_MISSING_TRIAL' THEN 1 WHEN 'ACTIVE' THEN 2 WHEN 'EXPIRED' THEN 3 WHEN 'PAID' THEN 4 ELSE 5 END, "organizationCreatedAt" DESC, "organizationId"
      LIMIT $3 OFFSET $4`, values);
    const total = result.rows[0]?.total ?? 0;
    HttpResponse.ok(res, { items: result.rows, total, limit: query.limit, offset: query.offset }, "Trial management status");
  },
  recoverTrial: async (req: Request, res: Response) => {
    const actor = (req as AuthRequest).user;
    const { organizationId } = req.parsedParams as { organizationId: string };
    const { reason } = req.body as { reason: string };
    try {
      const service = new TrialEnrollmentService(new PostgresTrialEnrollmentRepository(pool), policyOrPending(), process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED === "true", process.env.BILLING_TRIAL_CATALOG_ENABLED === "true");
      const recovered = await service.enroll({ organizationId, actorUserId: actor.sub, actorType: "PLATFORM", recoveryReason: reason,
        planCode: "BASIC", interval: "MONTH", idempotencyKey: `platform-trial-recovery:${organizationId}` });
      return HttpResponse.ok(res, { ...recovered, status: "TRIALING" }, recovered.replayed ? "Existing trial enrollment confirmed; no dates were changed" : "Basic trial activated and audited");
    } catch (error) {
      if (error instanceof TrialEnrollmentError) throw new AppError(error.message, error.statusCode);
      throw error;
    }
  },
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
