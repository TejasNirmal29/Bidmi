import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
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
    const org = await platformService.updateOrganization(
      req.params.id as string,
      req.body as UpdateOrganizationDtoType,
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
    const planCode = (req.body as AssignPlanDtoType).planCode;
    const org = await platformService.assignPlan(
      req.params.id as string,
      planCode,
      (req as AuthRequest).user,
      req.ip,
    );
    HttpResponse.ok(res, org, "Plan assigned");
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
