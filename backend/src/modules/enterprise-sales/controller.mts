import { Router, type Request, type Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { validate } from "@/lib/validator.mts";
import { authenticate, requirePlatform } from "@/middlewares/authMiddleware.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import HttpResponse from "@/utils/response.mts";
import AuditService from "@/utils/audit.service.mts";
import { AUDIT } from "@/constants/main.mts";
import { strictRateLimit } from "@/middlewares/rate-limit.middleware.mts";
import { CreateEnterpriseInquiryDto, EnterpriseInquiryListQueryDto, EnterpriseInquiryParamsDto, EnterpriseInquiryStatusDto } from "./dto.mts";
import { enterpriseSalesService } from "./service.mts";

const router = Router();
const platformRouter = Router();

router.post("/inquiries", strictRateLimit, validate(CreateEnterpriseInquiryDto), asyncHandler(async (req: Request, res: Response) => {
  const result = await enterpriseSalesService.createInquiry(req.body);
  HttpResponse.created(res, result, "Enterprise enquiry received. Our team will follow up.");
}));

platformRouter.use(authenticate, requirePlatform);
platformRouter.get("/inquiries", validate(EnterpriseInquiryListQueryDto, "query"), asyncHandler(async (req: Request, res: Response) => {
  const query = req.parsedQuery as { status?: "NEW" | "CONTACTED" | "QUALIFIED" | "CLOSED"; limit: number; cursor?: string };
  HttpResponse.ok(res, await enterpriseSalesService.list(query), "Enterprise enquiries retrieved");
}));
platformRouter.patch("/inquiries/:id/status", validate(EnterpriseInquiryParamsDto, "params"), validate(EnterpriseInquiryStatusDto), asyncHandler(async (req: Request, res: Response) => {
  const actor = req.user;
  if (!actor) throw new AppError("Unauthorized", 401);
  const params = req.parsedParams as { id: string };
  const result = await enterpriseSalesService.updateStatus(params.id, req.body.status);
  void AuditService.log({
    action: AUDIT.ENTERPRISE_INQUIRY_STATUS_UPDATED,
    entityType: "EnterpriseInquiry",
    entityId: result.id,
    performedByUserId: actor.sub,
    organizationId: null,
    description: `Enterprise inquiry status changed to ${result.status}`,
    changePayload: { status: result.status },
    ipAddress: req.ip,
  });
  HttpResponse.ok(res, { id: result.id, status: result.status }, "Enterprise enquiry status updated");
}));

router.use("/platform", platformRouter);
export default router;
