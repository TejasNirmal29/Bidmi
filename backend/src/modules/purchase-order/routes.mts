import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireBuyerOrVendor,
  requireVendor,
  requirePermission,
  type AuthRequest,
} from "@/middlewares/authMiddleware.mts";
import type { Request, Response, NextFunction } from "express";
import { AppError } from "@/middlewares/error.middleware.mts";
import { hasFeature } from "@/lib/planLimits.mts";
import { prismaUnscoped } from "@/lib/prisma.mts";
import { effectiveSubscriptionStatus } from "@/modules/iravya-procurement/subscriptionSyncPolicy.mts";
import {
  optionalUploadMiddleware,
  mergeUploadedDocumentUrl,
} from "@/middlewares/upload.mts";
import { purchaseOrderController } from "./controller.mts";
import {
  validateGeneratePurchaseOrder,
  validateUpdatePurchaseOrder,
  validateAcknowledgePurchaseOrder,
  validateMarkDelivered,
  validateAddPoDocument,
  validateUpdatePoDocument,
  validateCreateLegacyPurchaseOrder,
  validateIssuePurchaseOrder,
  validateRejectPurchaseOrder,
  validateAmendPurchaseOrder,
  validateListPurchaseOrdersQuery,
  validateListVendorPurchaseOrdersQuery,
  validatePoBudgetPreviewQuery,
  validateRfqIdParam,
  validateIdParam,
  validatePoAndDocIdParam,
} from "./validation.mts";

const router = Router();
const requirePoFeature = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
  const user = (req as AuthRequest).user;
  if (!user) return next(new AppError("Unauthorized", 401));
  try {
    const purchaseOrderId = typeof req.params.id === "string" ? req.params.id : undefined;
    if (user.actorType === "VENDOR" && user.vendorId) {
      const vendor = await prismaUnscoped.vendor.findFirst({
        where: { id: user.vendorId, status: "ACTIVE", isIravyaProcurementOnly: true, organization: { deletedAt: null, isIravyaVendorTenant: true } },
        select: { id: true },
      });
      if (vendor) {
        if (req.path === "/vendor/purchase-orders" && req.method === "GET") {
          req.query.origin = "IRAVYA";
          return next();
        }
        if (purchaseOrderId) {
          const purchaseOrder = await prismaUnscoped.purchaseOrder.findFirst({
            where: { id: purchaseOrderId, vendorId: user.vendorId, origin: "IRAVYA" },
            select: { id: true },
          });
          if (purchaseOrder) return next();
        }
        throw new AppError("Purchase order not found", 404);
      }
      if (user.organizationId && await hasFeature(user.organizationId, "purchaseOrders")) return next();
      throw new AppError("Purchase Orders are not included in this plan", 403);
    }

    if (user.actorType === "BUYER" && user.organizationId) {
      if (await hasFeature(user.organizationId, "purchaseOrders")) return next();
      const subscription = await prismaUnscoped.iravyaProcurementSubscription.findUnique({
        where: { organizationId: user.organizationId },
        select: { status: true, startsAt: true, endsAt: true },
      });
      if (!subscription || effectiveSubscriptionStatus(subscription, new Date()) !== "ACTIVE") {
        throw new AppError("Purchase Orders are not included in this plan", 403);
      }
      if (req.method === "GET" && req.path === "/purchase-orders") {
        if (req.query.origin !== "IRAVYA") throw new AppError("Use the Iravya Procurement purchase orders view", 403);
        return next();
      }
      if (purchaseOrderId) {
        const purchaseOrder = await prismaUnscoped.purchaseOrder.findFirst({
          where: { id: purchaseOrderId, organizationId: user.organizationId, origin: "IRAVYA" },
          select: { id: true },
        });
        if (purchaseOrder) return next();
      }
      throw new AppError("Purchase Orders are not included in this plan", 403);
    }

    if (user.organizationId && await hasFeature(user.organizationId, "purchaseOrders")) return next();

    throw new AppError("Purchase Orders are not included in this plan", 403);
  } catch (error) {
    next(error);
  }
};

router.post(
  "/rfqs/:rfqId/purchase-orders",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_ADMIN"),
  validateRfqIdParam,
  validateGeneratePurchaseOrder,
  purchaseOrderController.generatePurchaseOrder,
);
router.get(
  "/purchase-orders",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_STAFF", "VIEWER"),
  validateListPurchaseOrdersQuery,
  purchaseOrderController.listBuyerPurchaseOrders,
);
router.post(
  "/purchase-orders/legacy",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_ADMIN"),
  validateCreateLegacyPurchaseOrder,
  purchaseOrderController.createLegacyPurchaseOrder,
);
router.get(
  "/purchase-orders/:id/export/pdf",
  authenticate,
  requireBuyerOrVendor,
  requirePoFeature,
  validateIdParam,
  purchaseOrderController.exportPdf,
);
router.get(
  "/purchase-orders/:id/budget-preview",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateIdParam,
  validatePoBudgetPreviewQuery,
  purchaseOrderController.getBudgetPreview,
);
router.get(
  "/purchase-orders/:id",
  authenticate,
  requireBuyerOrVendor,
  requirePoFeature,
  validateIdParam,
  purchaseOrderController.getPurchaseOrder,
);
router.patch(
  "/purchase-orders/:id",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_ADMIN"),
  validateIdParam,
  validateUpdatePurchaseOrder,
  purchaseOrderController.updatePurchaseOrder,
);
router.post(
  "/purchase-orders/:id/submit-approval",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_ADMIN"),
  validateIdParam,
  purchaseOrderController.submitForApproval,
);
router.post(
  "/purchase-orders/:id/approve",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_ADMIN"),
  validateIdParam,
  purchaseOrderController.approvePurchaseOrder,
);
router.post(
  "/purchase-orders/:id/reject",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_ADMIN"),
  validateIdParam,
  validateRejectPurchaseOrder,
  purchaseOrderController.rejectPurchaseOrder,
);
router.post(
  "/purchase-orders/:id/amend",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_ADMIN"),
  validateIdParam,
  validateAmendPurchaseOrder,
  purchaseOrderController.amendPurchaseOrder,
);
router.post(
  "/purchase-orders/:id/issue",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_ADMIN"),
  validateIdParam,
  validateIssuePurchaseOrder,
  purchaseOrderController.issuePurchaseOrder,
);
router.post(
  "/purchase-orders/:id/cancel",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_ADMIN"),
  validateIdParam,
  purchaseOrderController.cancelPurchaseOrder,
);
router.post(
  "/purchase-orders/:id/acknowledge",
  authenticate,
  requireVendor,
  requirePoFeature,
  validateIdParam,
  validateAcknowledgePurchaseOrder,
  purchaseOrderController.acknowledgePurchaseOrder,
);
router.post(
  "/purchase-orders/:id/deliver",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateIdParam,
  validateMarkDelivered,
  purchaseOrderController.markDelivered,
);
router.post(
  "/purchase-orders/:id/documents",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_ADMIN"),
  optionalUploadMiddleware("po"),
  mergeUploadedDocumentUrl,
  validateIdParam,
  validateAddPoDocument,
  purchaseOrderController.addDocument,
);
router.patch(
  "/purchase-orders/:id/documents/:docId",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_ADMIN"),
  validatePoAndDocIdParam,
  validateUpdatePoDocument,
  purchaseOrderController.updateDocument,
);
router.delete(
  "/purchase-orders/:id/documents/:docId",
  authenticate,
  requireBuyer,
  requirePoFeature,
  requirePermission("PROCUREMENT_ADMIN"),
  validatePoAndDocIdParam,
  purchaseOrderController.deleteDocument,
);
router.get(
  "/vendor/purchase-orders",
  authenticate,
  requireVendor,
  requirePoFeature,
  validateListVendorPurchaseOrdersQuery,
  purchaseOrderController.listMyPurchaseOrders,
);

export default router;
