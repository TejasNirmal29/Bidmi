import { Router } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { authenticate, requireBuyer, requirePermission } from "@/middlewares/authMiddleware.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import asyncHandler from "@/lib/asyncHandler.mts";
import { validate } from "@/lib/validator.mts";
import { iravyaProcurementController as controller } from "./controller.mts";
import { CreateRequestDto, IdParamDto, OfferAttachmentParamDto, ProcurementMessageDto, ReceiveOffersDto, ReviewRequestDto, RiplAttachmentParamDto, RiplOfferAttachmentQueryDto, RiplStatusDto, SelectOfferDto, UpdateRequestDto } from "./validation.mts";
import { verifyRiplSignature, verifyRiplUploadSignature } from "./service.mts";

const router = Router();
const offerUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }).single("file");
// This endpoint parses multipart data into memory before its file digest can be
// checked, so cap unauthenticated upload attempts independently of the API limit.
const riplOfferUploadRateLimit = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many file uploads. Try again shortly." },
});
const requireRiplUpload = (req: import("express").Request, _res: import("express").Response, next: import("express").NextFunction) => {
  if (!verifyRiplUploadSignature(req, req.file)) return next(new AppError("Unauthorized RIPL file upload", 401));
  next();
};
const requireRipl = (req: import("express").Request, _res: import("express").Response, next: import("express").NextFunction) => {
  if (!verifyRiplSignature(req)) return next(new AppError("Unauthorized RIPL service request", 401));
  next();
};

// RIPL server-to-server callback. Authentication uses the shared secret configured on both sides.
router.post("/iravya-procurement/ripl/:id/offers", requireRipl, validate(IdParamDto, "params"), validate(ReceiveOffersDto), asyncHandler(controller.receiveOffers));
router.post("/iravya-procurement/ripl/:id/status", requireRipl, validate(IdParamDto, "params"), validate(RiplStatusDto), asyncHandler(controller.receiveStatus));
router.get("/iravya-procurement/ripl/:id/attachments/:attachmentId", requireRipl, validate(RiplAttachmentParamDto, "params"), asyncHandler(controller.downloadAttachment));
router.post("/iravya-procurement/ripl/:id/offer-attachments", riplOfferUploadRateLimit, validate(IdParamDto, "params"), validate(RiplOfferAttachmentQueryDto, "query"), offerUpload, requireRiplUpload, asyncHandler(controller.uploadOfferAttachment));
router.get("/iravya-procurement/ripl/:id/messages", validate(IdParamDto, "params"), requireRipl, asyncHandler(controller.riplMessages));
router.post("/iravya-procurement/ripl/:id/messages", validate(IdParamDto, "params"), validate(ProcurementMessageDto), requireRipl, asyncHandler(controller.sendRiplMessage));

router.use("/iravya-procurement", authenticate, requireBuyer);
router.get("/iravya-procurement/subscription/summary", asyncHandler(controller.subscriptionSummary));
router.get("/iravya-procurement/subscription", asyncHandler(controller.config));
router.get("/iravya-procurement/subscription-sync/outbox", requirePermission("PROCUREMENT_ADMIN"), asyncHandler(controller.syncOutbox));
router.post("/iravya-procurement/subscription-sync/outbox/:id/retry", requirePermission("PROCUREMENT_ADMIN"), validate(z.object({ id: z.uuid() }), "params"), asyncHandler(controller.retrySyncOutbox));
router.get("/iravya-procurement/catalog", asyncHandler(controller.catalog));
router.get("/iravya-procurement/requests", asyncHandler(controller.list));
router.post("/iravya-procurement/requests", requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validate(CreateRequestDto), asyncHandler(controller.create));
router.get("/iravya-procurement/requests/:id", validate(IdParamDto, "params"), asyncHandler(controller.get));
router.get("/iravya-procurement/requests/:id/messages", validate(IdParamDto, "params"), asyncHandler(controller.buyerMessages));
router.post("/iravya-procurement/requests/:id/messages", requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validate(IdParamDto, "params"), validate(ProcurementMessageDto), asyncHandler(controller.sendBuyerMessage));
router.get("/iravya-procurement/requests/:id/offers/:tier/attachments/:attachmentId", validate(OfferAttachmentParamDto.extend({ tier: z.enum(["L1", "L2", "L3"]) }), "params"), asyncHandler(controller.downloadOfferAttachment));
router.patch("/iravya-procurement/requests/:id", requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validate(IdParamDto, "params"), validate(UpdateRequestDto), asyncHandler(controller.update));
router.post("/iravya-procurement/requests/:id/submit", requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validate(IdParamDto, "params"), asyncHandler(controller.submit));
router.post("/iravya-procurement/requests/:id/review", requirePermission("PROCUREMENT_ADMIN"), validate(IdParamDto, "params"), validate(ReviewRequestDto), asyncHandler(controller.review));
router.post("/iravya-procurement/requests/:id/retry", requirePermission("PROCUREMENT_ADMIN"), validate(IdParamDto, "params"), asyncHandler(controller.retry));
router.post("/iravya-procurement/requests/:id/select-offer", requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validate(IdParamDto, "params"), validate(SelectOfferDto), asyncHandler(controller.selectOffer));

export default router;
