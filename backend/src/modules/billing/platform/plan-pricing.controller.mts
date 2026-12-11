import type { Request, Response } from "express";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import HttpResponse from "@/utils/response.mts";
import { PlatformPlanPricingService } from "./plan-pricing.service.mts";
import { PlanPricingConflictError } from "./plan-pricing.repository.mts";
import type { ConfigurePlanPriceDtoType, LinkPlanPriceProviderDtoType, ReviewPlanPriceDtoType, SavePlanPriceDraftDtoType, SubmitPlanPriceApprovalDtoType, SyncRazorpayPlanDtoType } from "./plan-pricing.dto.mts";
import { PENDING_COMMERCIAL_POLICY } from "../domain/commercial-policy.mts";
import { readCommercialPolicy } from "../domain/commercial-policy-runtime.mts";

const service = new PlatformPlanPricingService();

function policyOrPending() {
  try { return readCommercialPolicy(process.env); } catch { return PENDING_COMMERCIAL_POLICY; }
}

function actorFor(req: Request) {
  const actor = (req as AuthRequest).user;
  return { userId: actor.sub, ipAddress: req.ip, userAgent: req.get("user-agent") };
}

function rethrow(error: unknown): never {
  if (error instanceof PlanPricingConflictError) throw new AppError(error.message, error.statusCode);
  throw error;
}

export const planPricingController = {
  list: async (_req: Request, res: Response) => HttpResponse.ok(res, await service.list(policyOrPending()), "Platform plan price catalog"),
  configureCatalogPrice: async (req: Request, res: Response) => {
    try {
      const result = await service.configureCatalogPrice(req.body as ConfigurePlanPriceDtoType, actorFor(req));
      return HttpResponse.ok(res, result, "Plan price configuration saved.");
    } catch (error) { return rethrow(error); }
  },
  createDraft: async (req: Request, res: Response) => {
    try {
      const result = await service.createDraft(req.body as SavePlanPriceDraftDtoType, actorFor(req));
      return HttpResponse.ok(res, result, result.reused ? "Existing matching draft price" : "Draft price saved; approval is still required");
    } catch (error) { return rethrow(error); }
  },
  submit: async (req: Request, res: Response) => {
    try {
      const body = req.body as SubmitPlanPriceApprovalDtoType;
      return HttpResponse.ok(res, await service.submitForApproval(String(req.params.priceId), actorFor(req), body.reason), "Price submitted for commercial approval; checkout remains disabled");
    } catch (error) { return rethrow(error); }
  },
  review: async (req: Request, res: Response) => {
    try {
      const body = req.body as ReviewPlanPriceDtoType;
      return HttpResponse.ok(res, await service.reviewSubmittedPrice(String(req.params.priceId), actorFor(req), body, policyOrPending()),
        body.decision === "APPROVE" ? "Commercial price approved; provider linking and checkout remain separate." : "Commercial price rejected; the immutable draft version remains inactive.");
    } catch (error) { return rethrow(error); }
  },
  linkProvider: async (req: Request, res: Response) => {
    try {
      const body = req.body as LinkPlanPriceProviderDtoType;
      return HttpResponse.ok(res, await service.linkProviderPlan(String(req.params.priceId), actorFor(req), body, policyOrPending(), process.env),
        "Local Razorpay Test Mode mapping saved; independent provider verification is still required.");
    } catch (error) { return rethrow(error); }
  },
  syncRazorpay: async (req: Request, res: Response) => {
    try {
      const body = req.body as SyncRazorpayPlanDtoType;
      const result = await service.syncWithRazorpay(String(req.params.priceId), actorFor(req), body, policyOrPending(), process.env);
      return HttpResponse.ok(res, result, "Plan price synchronized with Razorpay Test Mode successfully.");
    } catch (error) { return rethrow(error); }
  },
};
