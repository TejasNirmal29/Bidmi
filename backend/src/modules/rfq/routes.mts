import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requirePermission,
} from "@/middlewares/authMiddleware.mts";
import { uploadMiddleware } from "@/middlewares/upload.mts";
import { rfqController } from "./controller.mts";
import {
  validateCreateRfq,
  validateUpdateRfq,
  validateRfqListQuery,
  validateReopenBidding,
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

router.get("/rfqs", authenticate, requireBuyer, validateRfqListQuery, rfqController.listRfqs);
router.get(
  "/rfqs/export",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  rfqController.exportAllRfqs,
);
router.get(
  "/rfqs/:id/export",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateIdParam,
  rfqController.exportRfq,
);
router.post("/rfqs", authenticate, requireBuyer, validateCreateRfq, rfqController.createRfq);
router.get("/rfqs/:id", authenticate, validateIdParam, rfqController.getRfq);
router.get(
  "/rfqs/:id/document-requirements",
  authenticate,
  validateIdParam,
  rfqController.getDocumentRequirements,
);
router.patch("/rfqs/:id", authenticate, requireBuyer, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateIdParam, validateUpdateRfq, rfqController.updateRfq);
router.post("/rfqs/:id/publish", authenticate, requireBuyer, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateIdParam, rfqController.publishRfq);
router.post("/rfqs/:id/open", authenticate, requireBuyer, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateIdParam, rfqController.openBidding);
router.post("/rfqs/:id/reopen", authenticate, requireBuyer, requirePermission("PROCUREMENT_ADMIN"), validateIdParam, validateReopenBidding, rfqController.reopenBidding);
router.post("/rfqs/:id/reopen-rfq", authenticate, requireBuyer, requirePermission("PROCUREMENT_ADMIN"), validateIdParam, validateReopenRfq, rfqController.reopenRfq);
router.get("/rfqs/:id/bid-rounds", authenticate, requireBuyer, validateIdParam, rfqController.listBidRounds);
router.get(
  "/rfqs/:id/bid-rounds/compare",
  authenticate,
  requireBuyer,
  validateIdParam,
  rfqController.compareBidRounds,
);
router.post("/rfqs/:id/complete", authenticate, requireBuyer, requirePermission("PROCUREMENT_ADMIN"), validateIdParam, rfqController.completeRfq);
router.post("/rfqs/:id/close", authenticate, requireBuyer, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateIdParam, rfqController.closeBidding);
router.post("/rfqs/:id/evaluate", authenticate, requireBuyer, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateIdParam, rfqController.moveToEvaluation);
router.post("/rfqs/:id/award", authenticate, requireBuyer, requirePermission("PROCUREMENT_ADMIN"), validateIdParam, validateAwardRfq, rfqController.awardRfq);
router.post("/rfqs/:id/cancel", authenticate, requireBuyer, requirePermission("PROCUREMENT_ADMIN"), validateIdParam, validateCancelRfq, rfqController.cancelRfq);
router.delete("/rfqs/:id", authenticate, requireBuyer, requirePermission("PROCUREMENT_ADMIN"), validateIdParam, rfqController.deleteRfq);
router.post("/rfqs/:id/invite-vendor", authenticate, requireBuyer, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateIdParam, validateInviteVendor, rfqController.inviteVendor);
router.put("/rfqs/:id/line-items", authenticate, requireBuyer, requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"), validateIdParam, validateUpsertLineItems, rfqController.upsertLineItems);
router.post("/rfqs/:id/attachments", authenticate, requireBuyer, uploadMiddleware("rfq"), validateIdParam, validateAddRfqAttachment, rfqController.addAttachment);
router.delete("/rfqs/:rfqId/attachments/:id", authenticate, requireBuyer, validateRfqAndIdParam, rfqController.deleteAttachment);

export default router;
