import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import HttpResponse from "@/utils/response.mts";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";
import { getPlanUsage } from "@/lib/planLimits.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";

export const orgPlanController = {
  getUsage: asyncHandler(async (req: Request, res: Response) => {
    const orgId = requireOrganizationId(
      (req as AuthRequest).user.organizationId,
    );
    const usage = await getPlanUsage(orgId);
    HttpResponse.ok(res, usage, "Organization plan usage");
  }),
};
