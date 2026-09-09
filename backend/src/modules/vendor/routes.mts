import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireVendor,
  requirePermission,
  requirePlanFeature,
} from "@/middlewares/authMiddleware.mts";
import {
  vendorDashboardController,
  vendorDirectoryController,
} from "./controller.mts";
import {
  validateVendorInvitationsQuery,
  validateVendorListQuery,
  validateCreateVendor,
  validateUpdateVendorProfile,
} from "./validation.mts";
import { validateIdParam } from "@/modules/rfq/validation.mts";
import { vendorBulkUpload } from "./bulk.mts";

const router = Router();
const requireVendorPortal = requirePlanFeature("vendorPortal");

router.get(
  "/vendor/invitations",
  authenticate,
  requireVendor,
  requireVendorPortal,
  validateVendorInvitationsQuery,
  vendorDashboardController.listInvitations,
);
router.get(
  "/vendor/profile",
  authenticate,
  requireVendor,
  requireVendorPortal,
  vendorDashboardController.getProfile,
);
router.patch(
  "/vendor/profile",
  authenticate,
  requireVendor,
  requireVendorPortal,
  validateUpdateVendorProfile,
  vendorDashboardController.updateProfile,
);
router.get(
  "/vendor/award-status",
  authenticate,
  requireVendor,
  requireVendorPortal,
  vendorDashboardController.getAwardStatus,
);
router.get(
  "/vendors/export",
  authenticate,
  requireBuyer,
  requireVendorPortal,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  vendorDirectoryController.export,
);
router.get(
  "/vendors/bulk-template",
  authenticate,
  requireBuyer,
  requireVendorPortal,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  vendorDirectoryController.bulkTemplate,
);
router.post(
  "/vendors/bulk",
  authenticate,
  requireBuyer,
  requireVendorPortal,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  vendorBulkUpload,
  vendorDirectoryController.bulkCreate,
);
router.get(
  "/vendors",
  authenticate,
  requireBuyer,
  requireVendorPortal,
  validateVendorListQuery,
  vendorDirectoryController.list,
);
router.post(
  "/vendors",
  authenticate,
  requireBuyer,
  requireVendorPortal,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateCreateVendor,
  vendorDirectoryController.create,
);
router.get(
  "/vendors/:id",
  authenticate,
  requireBuyer,
  requireVendorPortal,
  validateIdParam,
  vendorDirectoryController.getById,
);
router.patch(
  "/vendors/:id",
  authenticate,
  requireBuyer,
  requireVendorPortal,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateIdParam,
  validateCreateVendor,
  vendorDirectoryController.update,
);
router.post(
  "/vendors/:id/send-login-invite",
  authenticate,
  requireBuyer,
  requireVendorPortal,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateIdParam,
  vendorDirectoryController.sendLoginInvite,
);
router.post(
  "/vendors/:id/reactivate",
  authenticate,
  requireBuyer,
  requireVendorPortal,
  requirePermission("PROCUREMENT_ADMIN"),
  validateIdParam,
  vendorDirectoryController.reactivate,
);
router.delete(
  "/vendors/:id",
  authenticate,
  requireBuyer,
  requireVendorPortal,
  requirePermission("PROCUREMENT_ADMIN"),
  validateIdParam,
  vendorDirectoryController.deactivate,
);

export default router;
