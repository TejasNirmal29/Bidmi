import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireVendor,
  requirePermission,
} from "@/middlewares/authMiddleware.mts";
import { uploadMiddleware } from "@/middlewares/upload.mts";
import { purchaseOrderController } from "./controller.mts";
import {
  validateGeneratePurchaseOrder,
  validateAcknowledgePurchaseOrder,
  validateMarkDelivered,
  validateAddPoDocument,
  validateRfqIdParam,
  validateIdParam,
} from "./validation.mts";

const router = Router();

router.post(
  "/rfqs/:rfqId/purchase-orders",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_ADMIN"),
  validateRfqIdParam,
  validateGeneratePurchaseOrder,
  purchaseOrderController.generatePurchaseOrder,
);
router.get(
  "/purchase-orders/:id",
  authenticate,
  validateIdParam,
  purchaseOrderController.getPurchaseOrder,
);
router.post(
  "/purchase-orders/:id/issue",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_ADMIN"),
  validateIdParam,
  purchaseOrderController.issuePurchaseOrder,
);
router.post(
  "/purchase-orders/:id/cancel",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_ADMIN"),
  validateIdParam,
  purchaseOrderController.cancelPurchaseOrder,
);
router.post(
  "/purchase-orders/:id/acknowledge",
  authenticate,
  requireVendor,
  validateIdParam,
  validateAcknowledgePurchaseOrder,
  purchaseOrderController.acknowledgePurchaseOrder,
);
router.post(
  "/purchase-orders/:id/deliver",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateIdParam,
  validateMarkDelivered,
  purchaseOrderController.markDelivered,
);
router.post(
  "/purchase-orders/:id/documents",
  authenticate,
  uploadMiddleware("po"),
  validateIdParam,
  validateAddPoDocument,
  purchaseOrderController.addDocument,
);
router.get(
  "/vendor/purchase-orders",
  authenticate,
  requireVendor,
  purchaseOrderController.listMyPurchaseOrders,
);

export default router;
