import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireBuyerOrVendor,
  requireVendor,
  requirePermission,
  requirePlanFeature,
} from "@/middlewares/authMiddleware.mts";
import {
  optionalUploadMiddleware,
  mergeUploadedAttachmentUrl,
} from "@/middlewares/upload.mts";
import { negotiationController } from "./controller.mts";
import {
  validateOpenNegotiation,
  validateSendNegotiationMessage,
  validateCloseNegotiation,
  validateListNegotiationsQuery,
  validateRfqIdParam,
  validateRfqAndIdParam,
} from "./validation.mts";

const router = Router();
const requireNegFeature = requirePlanFeature("negotiations");

router.get(
  "/negotiations",
  authenticate,
  requireBuyer,
  requireNegFeature,
  validateListNegotiationsQuery,
  negotiationController.listAllForBuyer,
);
router.get(
  "/vendor/negotiations",
  authenticate,
  requireVendor,
  requireNegFeature,
  validateListNegotiationsQuery,
  negotiationController.listAllForVendor,
);

router.get(
  "/rfqs/:rfqId/negotiations",
  authenticate,
  requireBuyerOrVendor,
  requireNegFeature,
  validateRfqIdParam,
  negotiationController.listByRfq,
);
router.post(
  "/rfqs/:rfqId/negotiations",
  authenticate,
  requireBuyer,
  requireNegFeature,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateRfqIdParam,
  validateOpenNegotiation,
  negotiationController.openNegotiation,
);
router.post(
  "/rfqs/:rfqId/negotiations/:id/messages",
  authenticate,
  requireBuyerOrVendor,
  requireNegFeature,
  optionalUploadMiddleware("negotiation"),
  mergeUploadedAttachmentUrl,
  validateRfqAndIdParam,
  validateSendNegotiationMessage,
  negotiationController.sendMessage,
);
router.post(
  "/rfqs/:rfqId/negotiations/:id/close",
  authenticate,
  requireBuyer,
  requireNegFeature,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateRfqAndIdParam,
  validateCloseNegotiation,
  negotiationController.closeNegotiation,
);

export default router;
