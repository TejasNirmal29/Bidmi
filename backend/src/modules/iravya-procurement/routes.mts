import { Router } from "express";
import { z } from "zod";
import { authenticate, requireBuyer, requirePermission } from "@/middlewares/authMiddleware.mts";
import asyncHandler from "@/lib/asyncHandler.mts";
import { validate } from "@/lib/validator.mts";
import { iravyaProcurementController as controller } from "./controller.mts";
import { CreateRequestDto, IdParamDto, OfferAttachmentParamDto, ProcurementMessageDto, RequestListQueryDto, ReviewRequestDto, SelectOfferDto, UpdateRequestDto } from "./validation.mts";

const router = Router();
router.use("/iravya-procurement", authenticate, requireBuyer);
router.get("/iravya-procurement/subscription/summary", asyncHandler(controller.subscriptionSummary));
router.get("/iravya-procurement/subscription", asyncHandler(controller.config));
router.get("/iravya-procurement/catalog", asyncHandler(controller.catalog));
router.get("/iravya-procurement/requests", validate(RequestListQueryDto, "query"), asyncHandler(controller.list));
router.post("/iravya-procurement/requests", requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validate(CreateRequestDto), asyncHandler(controller.create));
router.get("/iravya-procurement/requests/:id", validate(IdParamDto, "params"), asyncHandler(controller.get));
router.get("/iravya-procurement/requests/:id/messages", validate(IdParamDto, "params"), asyncHandler(controller.buyerMessages));
router.post("/iravya-procurement/requests/:id/messages", requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validate(IdParamDto, "params"), validate(ProcurementMessageDto), asyncHandler(controller.sendBuyerMessage));
router.get("/iravya-procurement/requests/:id/offers/:tier/attachments/:attachmentId", validate(OfferAttachmentParamDto.extend({ tier: z.enum(["L1", "L2", "L3"]) }), "params"), asyncHandler(controller.downloadOfferAttachment));
router.patch("/iravya-procurement/requests/:id", requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validate(IdParamDto, "params"), validate(UpdateRequestDto), asyncHandler(controller.update));
router.post("/iravya-procurement/requests/:id/submit", requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validate(IdParamDto, "params"), asyncHandler(controller.submit));
router.post("/iravya-procurement/requests/:id/review", requirePermission("PROCUREMENT_ADMIN"), validate(IdParamDto, "params"), validate(ReviewRequestDto), asyncHandler(controller.review));
router.post("/iravya-procurement/requests/:id/select-offer", requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validate(IdParamDto, "params"), validate(SelectOfferDto), asyncHandler(controller.selectOffer));

export default router;
