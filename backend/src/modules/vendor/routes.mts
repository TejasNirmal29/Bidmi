import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireVendor,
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
router.post(
  "/vendors/:id/send-login-invite",
  authenticate,
  requireBuyer,
  vendorDirectoryController.sendLoginInvite,
);

export default router;
