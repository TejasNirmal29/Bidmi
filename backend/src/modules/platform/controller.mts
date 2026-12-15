import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import HttpResponse from "@/utils/response.mts";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";
import { iravyaProcurementService } from "@/modules/iravya-procurement/service.mts";
import AuditService from "@/utils/audit.service.mts";
import { AUDIT } from "@/constants/main.mts";
import platformService from "./service.mts";
import type {
  AssignPlanDtoType,
  CreateOrganizationDtoType,
  UpdateOrganizationDtoType,
  CreatePlanDtoType,
  UpdatePlanDtoType,
  DuplicatePlanDtoType,
  CreatePlatformOperatorDtoType,
  UpdatePlatformOperatorDtoType,
  PlatformAuditQueryDtoType,
  ListOrganizationsQueryDtoType,
  SoftDeleteOrganizationDtoType,
} from "./dto.mts";
import type { ConfigureSubscriptionDtoType } from "@/modules/iravya-procurement/validation.mts";
import { pool } from "@/lib/prisma.mts";
import { readCommercialPolicy } from "@/modules/billing/domain/commercial-policy-runtime.mts";
import { PENDING_COMMERCIAL_POLICY } from "@/modules/billing/domain/commercial-policy.mts";
import { readRazorpayConfig } from "@/modules/billing/providers/razorpay/config.mts";
import { createConfiguredRazorpayProvider } from "@/modules/billing/providers/razorpay/local-fake-provider-runtime.mts";
import { PostgresBillingProviderOperationStore } from "@/modules/billing/providers/razorpay/provider-operation-store.mts";
import { RazorpaySubscriptionOperationService } from "@/modules/billing/providers/razorpay/provider-operation-service.mts";
import { AnnualPlanRequestError, AnnualPlanRequestService } from "@/modules/billing/services/annual-plan-request.service.mts";
import { PostgresSubscriptionCancellationRepository } from "@/modules/billing/repositories/subscription-cancellation.repository.mts";
import { SubscriptionCancellationError, SubscriptionCancellationService } from "@/modules/billing/services/subscription-cancellation.service.mts";

function createPlatformCancellationService() {
  const env = process.env;
  const providerConfig = readRazorpayConfig(env);
  let policy = PENDING_COMMERCIAL_POLICY;
  try { policy = readCommercialPolicy(env); } catch { /* Keep cancellations disabled by policy until configuration is valid. */ }
  const operations = providerConfig.enabled
    ? new RazorpaySubscriptionOperationService(
      new PostgresBillingProviderOperationStore(pool),
      createConfiguredRazorpayProvider(providerConfig, env),
      providerConfig.mode,
    )
    : { cancelSubscription: async () => { throw new SubscriptionCancellationError(503, "Razorpay is unavailable"); } };
  return new SubscriptionCancellationService(
    new PostgresSubscriptionCancellationRepository(pool),
    operations,
    policy,
    providerConfig.enabled,
  );
}

async function preparePlatformPlanAssignment(
  req: Request,
  organizationId: string,
  input: { planCode?: string; planPriceId?: string | null; platformAccessUntil?: string | null; planAssignmentReason?: string; forcePlanOverride?: boolean },
) {
  if (input.planCode === undefined && input.planPriceId === undefined && input.platformAccessUntil === undefined) return;
  const preflight = await platformService.preflightOrganizationPlanAssignment(organizationId, input);
  if (!preflight.changed || !preflight.hasActiveSubscription) return;
  if (!input.forcePlanOverride) return;
  const idempotencyKey = req.get("Idempotency-Key") ?? "";
  try {
    await createPlatformCancellationService().request({
      organizationId,
      idempotencyKey,
      atPeriodEnd: false,
      source: "PLATFORM_ADMIN_OVERRIDE",
      reason: input.planAssignmentReason,
    });
    const pendingReplacements = await pool.query<{ id: string; replacementProviderSubscriptionId: string | null }>(
      `SELECT id, "replacementProviderSubscriptionId"
       FROM billing_subscription_replacements
       WHERE "organizationId" = $1
         AND status IN ('CREATING', 'AWAITING_AUTHORIZATION', 'AUTHORIZED', 'RECONCILIATION_REQUIRED')`,
      [organizationId],
    );
    if (pendingReplacements.rows.length > 0) {
      const config = readRazorpayConfig(process.env);
      const provider = config.enabled ? createConfiguredRazorpayProvider(config, process.env) : null;
      for (const rep of pendingReplacements.rows) {
        if (rep.replacementProviderSubscriptionId && provider) {
          const snap = await provider.fetchSubscription(rep.replacementProviderSubscriptionId).catch(() => null);
          if (snap && snap.status.toLowerCase() !== "cancelled") {
            await new RazorpaySubscriptionOperationService(
              new PostgresBillingProviderOperationStore(pool), provider, config.mode,
            ).cancelSubscription({
              organizationId,
              subscriptionId: rep.replacementProviderSubscriptionId,
              atPeriodEnd: false,
              idempotencyKey: `platform-override-replacement-cancel:${rep.id}:${idempotencyKey}`,
            }).catch(() => undefined);
          }
        }
        await pool.query(
          `UPDATE billing_subscription_replacements SET status = 'CANCELED', "updatedAt" = now()
           WHERE id = $1 AND "organizationId" = $2`,
          [rep.id, organizationId],
        );
      }
    }
  } catch (error) {
    if (error instanceof SubscriptionCancellationError) {
      throw new AppError(error.message, error.statusCode, { blockers: error.blockers });
    }
    throw error;
  }
}

class PlatformController {
  listProcurementCatalogs = asyncHandler(async (req: Request, res: Response) => {
    const includeArchived = (req.parsedQuery as { includeArchived?: boolean } | undefined)?.includeArchived ?? false;
    HttpResponse.ok(res, await iravyaProcurementService.listPlatformProcurementCatalogs(includeArchived), "Procurement industry catalogs");
  });

  getProcurementCatalog = asyncHandler(async (req: Request, res: Response) => {
    HttpResponse.ok(res, await iravyaProcurementService.getPlatformProcurementCatalog(req.params.catalogId as string), "Industry catalog");
  });

  createProcurementCatalog = asyncHandler(async (req: Request, res: Response) => {
    const result = await iravyaProcurementService.createPlatformProcurementCatalog(req.body.name);
    await this.logCatalogChange(req, "IravyaIndustryCatalog", result.id, `Created industry catalog ${result.name}`);
    HttpResponse.created(res, result, "Industry catalog created");
  });

  updateProcurementCatalogStatus = asyncHandler(async (req: Request, res: Response) => {
    const result = await iravyaProcurementService.setPlatformProcurementCatalogStatus(req.params.catalogId as string, req.body.isActive);
    await this.logCatalogChange(req, "IravyaIndustryCatalog", result.id, `${result.isActive ? "Activated" : "Archived"} industry catalog ${result.name}`);
    HttpResponse.ok(res, result, "Industry catalog updated");
  });

  createProcurementCategory = asyncHandler(async (req: Request, res: Response) => {
    const result = await iravyaProcurementService.createPlatformProcurementCategory(req.params.catalogId as string, req.body.name);
    await this.logCatalogChange(req, "IravyaProcurementCategory", result.id, `Added category ${result.name}`);
    HttpResponse.created(res, result, "Procurement category created");
  });

  updateProcurementCategoryStatus = asyncHandler(async (req: Request, res: Response) => {
    const result = await iravyaProcurementService.setPlatformProcurementCategoryStatus(req.params.categoryId as string, req.body.isActive);
    await this.logCatalogChange(req, "IravyaProcurementCategory", result.id, `${result.isActive ? "Activated" : "Archived"} category ${result.name}`);
    HttpResponse.ok(res, result, "Procurement category updated");
  });

  getProcurementCategory = asyncHandler(async (req: Request, res: Response) => {
    HttpResponse.ok(res, await iravyaProcurementService.getPlatformProcurementCategory(req.params.categoryId as string, (req.parsedQuery ?? req.query) as never), "Procurement category items");
  });

  createProcurementItem = asyncHandler(async (req: Request, res: Response) => {
    const result = await iravyaProcurementService.createPlatformProcurementItem(req.params.categoryId as string, req.body.name);
    await this.logCatalogChange(req, "IravyaProcurementItem", result.id, `Added catalog item ${result.name}`);
    HttpResponse.created(res, result, "Procurement item created");
  });

  updateProcurementItemStatus = asyncHandler(async (req: Request, res: Response) => {
    const result = await iravyaProcurementService.setPlatformProcurementItemStatus(req.params.itemId as string, req.body.isActive);
    await this.logCatalogChange(req, "IravyaProcurementItem", result.id, `${result.isActive ? "Activated" : "Archived"} catalog item ${result.name}`);
    HttpResponse.ok(res, result, "Procurement item updated");
  });

  private async logCatalogChange(req: Request, entityType: string, entityId: string, description: string) {
    const user = (req as AuthRequest).user;
    await AuditService.log({ action: AUDIT.PLATFORM_CONFIG_UPDATED, entityType, entityId, performedByUserId: user?.sub, description, ipAddress: req.ip });
  }

  getIravyaSubscription = asyncHandler(async (req: Request, res: Response) => {
    const subscription = await iravyaProcurementService.getSubscription(req.params.id as string);
    HttpResponse.ok(res, subscription, "Iravya Procurement subscription retrieved");
  });

  configureIravyaSubscription = asyncHandler(async (req: Request, res: Response) => {
    const subscription = await iravyaProcurementService.configureSubscription(
      req.params.id as string,
      req.body as ConfigureSubscriptionDtoType,
    );
    const user = (req as AuthRequest).user;
    await AuditService.log({
      action: AUDIT.PLATFORM_CONFIG_UPDATED,
      entityType: "IravyaProcurementSubscription",
      entityId: req.params.id as string,
      organizationId: req.params.id as string,
      performedByUserId: user.sub,
      description: "Legacy Iravya Procurement access configured",
      changePayload: {
        status: subscription.status,
        tier: subscription.tier,
        monthlyRequestLimit: subscription.monthlyRequestLimit,
        catalogIndustries: subscription.catalogIndustries,
        defaultIndustry: subscription.defaultIndustry,
        allowVendorNameVisibility: subscription.allowVendorNameVisibility,
      },
    });
    HttpResponse.ok(res, subscription, "Iravya Procurement subscription updated");
  });

  getDashboard = asyncHandler(async (_req: Request, res: Response) => {
    const data = await platformService.getDashboard();
    HttpResponse.ok(res, data, "Platform dashboard");
  });

  listPlans = asyncHandler(async (_req: Request, res: Response) => {
    const plans = await platformService.listPlans();
    HttpResponse.ok(res, plans, "Plans retrieved");
  });

  createPlan = asyncHandler(async (req: Request, res: Response) => {
    const plan = await platformService.createPlan(
      req.body as CreatePlanDtoType,
      (req as AuthRequest).user,
      req.ip,
    );
    HttpResponse.created(res, plan, "Plan created");
  });

  updatePlan = asyncHandler(async (req: Request, res: Response) => {
    const plan = await platformService.updatePlan(
      String(req.params.code),
      req.body as UpdatePlanDtoType,
      (req as AuthRequest).user,
      req.ip,
    );
    HttpResponse.ok(res, plan, "Plan updated");
  });

  duplicatePlan = asyncHandler(async (req: Request, res: Response) => {
    const plan = await platformService.duplicatePlan(
      String(req.params.code),
      req.body as DuplicatePlanDtoType,
      (req as AuthRequest).user,
      req.ip,
    );
    HttpResponse.created(res, plan, "Plan duplicated");
  });

  listOrganizations = asyncHandler(async (req: Request, res: Response) => {
    const orgs = await platformService.listOrganizations(
      (req.parsedQuery as ListOrganizationsQueryDtoType) ?? {
        page: 1,
        limit: 20,
        includeDeleted: false,
      },
    );
    HttpResponse.ok(res, orgs, "Organizations retrieved");
  });

  getOrganization = asyncHandler(async (req: Request, res: Response) => {
    const org = await platformService.getOrganization(req.params.id as string);
    HttpResponse.ok(res, org, "Organization retrieved");
  });

  createOrganization = asyncHandler(async (req: Request, res: Response) => {
    const org = await platformService.createOrganization(
      req.body as CreateOrganizationDtoType,
      (req as AuthRequest).user,
      req.ip,
    );
    HttpResponse.created(res, org, "Organization created");
  });

  updateOrganization = asyncHandler(async (req: Request, res: Response) => {
    const dto = req.body as UpdateOrganizationDtoType;
    const id = req.params.id as string;
    await preparePlatformPlanAssignment(req, id, dto);
    const org = await platformService.updateOrganization(
      id,
      dto,
      (req as AuthRequest).user,
      req.ip,
    );
    HttpResponse.ok(res, org, "Organization updated");
  });

  suspendOrganization = asyncHandler(async (req: Request, res: Response) => {
    const org = await platformService.suspendOrganization(
      req.params.id as string,
      (req as AuthRequest).user,
      req.ip,
    );
    HttpResponse.ok(res, org, "Organization suspended");
  });

  activateOrganization = asyncHandler(async (req: Request, res: Response) => {
    const org = await platformService.activateOrganization(
      req.params.id as string,
      (req as AuthRequest).user,
      req.ip,
    );
    HttpResponse.ok(res, org, "Organization activated");
  });

  softDeleteOrganization = asyncHandler(async (req: Request, res: Response) => {
    const org = await platformService.softDeleteOrganization(
      req.params.id as string,
      (req.body as SoftDeleteOrganizationDtoType) ?? {},
      (req as AuthRequest).user,
      req.ip,
    );
    HttpResponse.ok(res, org, "Organization soft-deleted");
  });

  restoreOrganization = asyncHandler(async (req: Request, res: Response) => {
    const org = await platformService.restoreOrganization(
      req.params.id as string,
      (req as AuthRequest).user,
      req.ip,
    );
    HttpResponse.ok(res, org, "Organization restored (still suspended)");
  });

  assignPlan = asyncHandler(async (req: Request, res: Response) => {
    const { planCode, planPriceId, platformAccessUntil, reason, forcePlanOverride } = req.body as AssignPlanDtoType;
    const id = req.params.id as string;
    await preparePlatformPlanAssignment(req, id, {
      planCode,
      planPriceId,
      platformAccessUntil,
      planAssignmentReason: reason,
      forcePlanOverride,
    });
    const org = await platformService.assignPlan(
      id,
      planCode,
      planPriceId,
      platformAccessUntil,
      reason,
      forcePlanOverride,
      (req as AuthRequest).user,
      req.ip,
    );
    HttpResponse.ok(res, org, "Plan assigned");
  });

  listAnnualPlanRequests = asyncHandler(async (req: Request, res: Response) => {
    const rawStatus = typeof req.query.status === "string" ? req.query.status.toUpperCase() : undefined;
    const status = rawStatus === "PENDING" || rawStatus === "FULFILLED" || rawStatus === "CANCELLED"
      ? rawStatus
      : undefined;
    const service = new AnnualPlanRequestService();
    const requests = await service.listPlatformRequests(status);
    HttpResponse.ok(res, requests, "Annual plan requests retrieved");
  });

  fulfillAnnualPlanRequest = asyncHandler(async (req: Request, res: Response) => {
    const id = req.params.id as string;
    const { reason, platformAccessUntil, forcePlanOverride } = req.body as {
      reason: string;
      platformAccessUntil?: string | null;
      forcePlanOverride?: boolean;
    };
    const service = new AnnualPlanRequestService({
      assignOrgPlan: async (
        organizationId,
        planCode,
        planPriceId,
        accessUntil,
        assignmentReason,
        override,
        actor,
        ip,
      ) => {
        await preparePlatformPlanAssignment(req, organizationId, {
          planCode,
          planPriceId,
          platformAccessUntil: accessUntil,
          planAssignmentReason: assignmentReason,
          forcePlanOverride: override,
        });
        return platformService.assignPlan(
          organizationId,
          planCode,
          planPriceId,
          accessUntil,
          assignmentReason,
          override,
          actor,
          ip,
        );
      },
    });
    try {
      const updated = await service.fulfillRequest({
        requestId: id,
        actor: (req as AuthRequest).user,
        reason,
        platformAccessUntil: platformAccessUntil ?? null,
        forcePlanOverride,
        ipAddress: req.ip,
      });
      HttpResponse.ok(res, updated, "Annual plan request fulfilled and plan assigned");
    } catch (error) {
      if (error instanceof AnnualPlanRequestError) {
        throw new AppError(error.message, error.statusCode);
      }
      throw error;
    }
  });

  cancelAnnualPlanRequest = asyncHandler(async (req: Request, res: Response) => {
    const id = req.params.id as string;
    const { reason } = req.body as { reason: string };
    const service = new AnnualPlanRequestService();
    try {
      const updated = await service.cancelRequest({
        requestId: id,
        actor: (req as AuthRequest).user,
        reason,
        ipAddress: req.ip,
      });
      HttpResponse.ok(res, updated, "Annual plan request cancelled");
    } catch (error) {
      if (error instanceof AnnualPlanRequestError) {
        throw new AppError(error.message, error.statusCode);
      }
      throw error;
    }
  });

  listOperators = asyncHandler(async (_req: Request, res: Response) => {
    const operators = await platformService.listOperators();
    HttpResponse.ok(res, operators, "Platform admins retrieved");
  });

  createOperator = asyncHandler(async (req: Request, res: Response) => {
    const operator = await platformService.createOperator(
      req.body as CreatePlatformOperatorDtoType,
      (req as AuthRequest).user,
      req.ip,
    );
    HttpResponse.created(res, operator, "Platform admin created");
  });

  updateOperator = asyncHandler(async (req: Request, res: Response) => {
    const operator = await platformService.updateOperator(
      req.params.id as string,
      req.body as UpdatePlatformOperatorDtoType,
      (req as AuthRequest).user,
    );
    HttpResponse.ok(res, operator, "Platform admin updated");
  });

  toggleOperator = asyncHandler(async (req: Request, res: Response) => {
    const operator = await platformService.toggleOperator(
      req.params.id as string,
      (req as AuthRequest).user,
    );
    HttpResponse.ok(res, operator, "Platform admin status updated");
  });

  listAuditLogs = asyncHandler(async (req: Request, res: Response) => {
    const result = await platformService.listAuditLogs(
      (req.parsedQuery as PlatformAuditQueryDtoType) ??
        (req.query as unknown as PlatformAuditQueryDtoType),
    );
    HttpResponse.ok(res, result, "Audit logs retrieved");
  });

  getAuditLog = asyncHandler(async (req: Request, res: Response) => {
    const row = await platformService.getAuditLog(req.params.id as string);
    HttpResponse.ok(res, row, "Audit log retrieved");
  });
  updateOrganizationEntitlementPolicy = asyncHandler(async (req: Request, res: Response) => {
    const data = await platformService.updateOrganizationEntitlementPolicy(
      String(req.params.id),
      req.body,
      req.user!,
      req.ip,
    );
    res.json({ success: true, message: "Organization entitlement policy updated", data });
  });
}

export default new PlatformController();
