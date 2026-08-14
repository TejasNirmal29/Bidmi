import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireVendor,
  requirePermission,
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

router.get(
  "/vendor/invitations",
  authenticate,
  requireVendor,
  validateVendorInvitationsQuery,
  vendorDashboardController.listInvitations,
);
router.get(
  "/vendor/profile",
  authenticate,
  requireVendor,
  vendorDashboardController.getProfile,
);
router.patch(
  "/vendor/profile",
  authenticate,
  requireVendor,
  validateUpdateVendorProfile,
  vendorDashboardController.updateProfile,
);
router.get(
  "/vendor/award-status",
  authenticate,
  requireVendor,
  vendorDashboardController.getAwardStatus,
);
router.get(
  "/vendors/export",
  authenticate,
  requireBuyer,
  vendorDirectoryController.export,
);
router.get(
  "/vendors/bulk-template",
  authenticate,
  requireBuyer,
  vendorDirectoryController.bulkTemplate,
);
router.post(
  "/vendors/bulk",
  authenticate,
  requireBuyer,
  vendorBulkUpload,
  vendorDirectoryController.bulkCreate,
);
router.get(
  "/vendors",
  authenticate,
  requireBuyer,
  validateVendorListQuery,
  vendorDirectoryController.list,
);
router.post(
  "/vendors",
  authenticate,
  requireBuyer,
  validateCreateVendor,
  vendorDirectoryController.create,
);
router.get(
  "/vendors/:id",
  authenticate,
  requireBuyer,
  validateIdParam,
  vendorDirectoryController.getById,
);
router.patch(
  "/vendors/:id",
  authenticate,
  requireBuyer,
  validateIdParam,
  validateCreateVendor,
  vendorDirectoryController.update,
);
router.post(
  "/vendors/:id/send-login-invite",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateIdParam,
  vendorDirectoryController.sendLoginInvite,
);
router.delete(
  "/vendors/:id",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_ADMIN"),
  validateIdParam,
  vendorDirectoryController.deactivate,
);

export default router;
