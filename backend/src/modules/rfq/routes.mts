import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireBuyerOrVendor,
  requirePermission,
  requirePlanFeature,
} from "@/middlewares/authMiddleware.mts";
import { uploadMiddleware, mergeUploadedDocumentUrl } from "@/middlewares/upload.mts";
import { rfqController } from "./controller.mts";
import {
  validateCreateRfq,
  validateUpdateRfq,
  validateRfqListQuery,
  validateReopenRfq,
  validateAwardRfq,
  validateCancelRfq,
  validateInviteVendor,
  validateAddRfqAttachment,
  validateUpsertLineItems,
  validateIdParam,
  validateRfqAndIdParam,
} from "./validation.mts";

const router = Router();
const requireRfqFeature = requirePlanFeature("rfq");

router.get("/rfqs", authenticate, requireBuyer, requireRfqFeature, validateRfqListQuery, rfqController.listRfqs);
router.get(
  "/rfqs/export",
  authenticate,
  requireBuyer,
  requireRfqFeature,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  rfqController.exportAllRfqs,
);
router.get(
  "/rfqs/:id/export",
  authenticate,
  requireBuyer,
  requireRfqFeature,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateIdParam,
  rfqController.exportRfq,
);
router.post("/rfqs", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateCreateRfq, rfqController.createRfq);
router.get("/rfqs/:id", authenticate, requireBuyerOrVendor, requireRfqFeature, validateIdParam, rfqController.getRfq);
router.get(
  "/rfqs/:id/document-requirements",
  authenticate,
  requireBuyerOrVendor,
  requireRfqFeature,
  validateIdParam,
  rfqController.getDocumentRequirements,
);
router.patch("/rfqs/:id", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateIdParam, validateUpdateRfq, rfqController.updateRfq);
router.post("/rfqs/:id/publish", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateIdParam, rfqController.publishRfq);
router.post("/rfqs/:id/open", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateIdParam, rfqController.openBidding);
router.post("/rfqs/:id/reopen-rfq", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_ADMIN"), validateIdParam, validateReopenRfq, rfqController.reopenRfq);
router.post("/rfqs/:id/complete", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_ADMIN"), validateIdParam, rfqController.completeRfq);
router.post("/rfqs/:id/close", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateIdParam, rfqController.closeBidding);
router.post("/rfqs/:id/evaluate", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateIdParam, rfqController.moveToEvaluation);
router.post("/rfqs/:id/award", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_ADMIN"), validateIdParam, validateAwardRfq, rfqController.awardRfq);
router.post("/rfqs/:id/cancel", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_ADMIN"), validateIdParam, validateCancelRfq, rfqController.cancelRfq);
router.delete("/rfqs/:id", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_ADMIN"), validateIdParam, rfqController.deleteRfq);
router.post("/rfqs/:id/invite-vendor", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateIdParam, validateInviteVendor, rfqController.inviteVendor);
router.put("/rfqs/:id/line-items", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateIdParam, validateUpsertLineItems, rfqController.upsertLineItems);
router.post("/rfqs/:id/attachments", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), uploadMiddleware("rfq"), mergeUploadedDocumentUrl, validateIdParam, validateAddRfqAttachment, rfqController.addAttachment);
router.delete("/rfqs/:rfqId/attachments/:id", authenticate, requireBuyer, requireRfqFeature, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateRfqAndIdParam, rfqController.deleteAttachment);

export default router;
