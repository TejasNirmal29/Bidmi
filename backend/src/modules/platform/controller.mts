import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import HttpResponse from "@/utils/response.mts";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";
import platformService from "./service.mts";
import type {
  CreateOrganizationDtoType,
  UpdateOrganizationDtoType,
  CreatePlanDtoType,
  UpdatePlanDtoType,
  CreatePlatformOperatorDtoType,
  UpdatePlatformOperatorDtoType,
  PlatformAuditQueryDtoType,
  ListOrganizationsQueryDtoType,
  SoftDeleteOrganizationDtoType,
} from "./dto.mts";

class PlatformController {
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
    const planCode = (req.body as { planCode: string }).planCode;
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
}

export default new PlatformController();
