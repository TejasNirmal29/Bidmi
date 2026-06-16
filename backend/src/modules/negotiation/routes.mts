import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireVendor,
  requirePermission,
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
  validateRfqIdParam,
  validateRfqAndIdParam,
} from "./validation.mts";

const router = Router();

router.get(
  "/negotiations",
  authenticate,
  requireBuyer,
  negotiationController.listAllForBuyer,
);
router.get(
  "/vendor/negotiations",
  authenticate,
  requireVendor,
  negotiationController.listAllForVendor,
);

router.get(
  "/rfqs/:rfqId/negotiations",
  authenticate,
  validateRfqIdParam,
  negotiationController.listByRfq,
);
router.post(
  "/rfqs/:rfqId/negotiations",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateRfqIdParam,
  validateOpenNegotiation,
  negotiationController.openNegotiation,
);
router.post(
  "/rfqs/:rfqId/negotiations/:id/messages",
  authenticate,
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
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateRfqAndIdParam,
  validateCloseNegotiation,
  negotiationController.closeNegotiation,
);

export default router;
