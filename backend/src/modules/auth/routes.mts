import { Router } from "express";
import { authController } from "./controller.mts";
import { authenticate } from "@/middlewares/authMiddleware.mts";
import { requireAdmin } from "@/middlewares/authMiddleware.mts";
import {
  authRateLimit,
  forgotPasswordRateLimit,
  strictRateLimit,
  customerRegistrationRateLimit,
  customerVerificationRateLimit,
} from "@/middlewares/rate-limit.middleware.mts";
import {
  validateBuyerLogin,
  validateVendorLogin,
  validatePlatformLogin,
  validateAdminLogin,
  validateForgotPassword,
  validateResetPassword,
  validateRefreshToken,
  validateChangePassword,
  validateUpdateBuyerPermission,
  validateCreateBuyerTeamMember,
  validateUpdateBuyerTeamMember,
  validateMfaVerify,
  validateMfaInitPublic,
  validateMfaSetupConfirm,
  validateMfaDisable,
  validateMfaRegenerateBackupCodes,
  validateMfaPolicyUpdate,
  validateStartCustomerRegistration,
  validateVerifyCustomerRegistration,
  validateResendCustomerRegistration,
} from "./validation.mts";

const router = Router();

// ── Public Routes ─────────────────────────────────────────────────────────────
router.post(
  "/customer-registration",
  customerRegistrationRateLimit,
  validateStartCustomerRegistration,
  authController.startCustomerRegistration,
);
router.post(
  "/customer-registration/resend",
  customerRegistrationRateLimit,
  validateResendCustomerRegistration,
  authController.resendCustomerRegistration,
);
router.post(
  "/customer-registration/verify",
  customerVerificationRateLimit,
  validateVerifyCustomerRegistration,
  authController.verifyCustomerRegistration,
);
router.post(
  "/buyer/login",
  authRateLimit,
  validateBuyerLogin,
  authController.buyerLogin,
);
router.post(
  "/vendor/login",
  authRateLimit,
  validateVendorLogin,
  authController.vendorLogin,
);
router.post(
  "/platform/login",
  strictRateLimit,
  validatePlatformLogin,
  authController.platformLogin,
);
router.post(
  "/admin/login",
  strictRateLimit,
  validateAdminLogin,
  authController.adminLogin,
);

router.post(
  "/refresh-token",
  authRateLimit,
  validateRefreshToken,
  authController.refreshToken,
);
router.post(
  "/forgot-password",
  forgotPasswordRateLimit,
  validateForgotPassword,
  authController.forgotPassword,
);
router.post(
  "/reset-password",
  authRateLimit,
  validateResetPassword,
  authController.resetPassword,
);

router.post(
  "/mfa/verify",
  authRateLimit,
  validateMfaVerify,
  authController.verifyMfaLogin,
);
router.post(
  "/mfa/setup/init",
  authRateLimit,
  validateMfaInitPublic,
  authController.initMfaSetupPublic,
);
router.post(
  "/mfa/setup/confirm",
  authRateLimit,
  validateMfaSetupConfirm,
  authController.confirmMfaSetupPublic,
);

// ── Protected Routes (Requires Access Token Integration) ─────────────────────
router.post(
  "/change-password",
  authenticate,
  validateChangePassword,
  authController.changePassword,
);
router.post("/logout", authenticate, authController.logout);
router.post("/logout-all", authenticate, authController.logoutAllDevices);
router.get("/me", authenticate, authController.me);
router.patch("/me", authenticate, async (req, res, next) => {
  try {
    const userId = req.user?.sub;
    if (!userId) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }
    const { name, jobTitle, phone } = req.body || {};
    const data: Record<string, string | null> = {};
    if (typeof name === "string" && name.trim()) {
      data.name = name.trim().slice(0, 120);
    }
    if (jobTitle !== undefined) {
      data.jobTitle = typeof jobTitle === "string" && jobTitle.trim() ? jobTitle.trim().slice(0, 120) : null;
    }
    if (phone !== undefined) {
      data.phone = typeof phone === "string" && phone.trim() ? phone.trim().slice(0, 40) : null;
    }
    const { prisma } = await import("@/lib/prisma.mts");
    const updated = await prisma.user.update({
      where: { id: userId },
      data,
      select: { id: true, name: true, jobTitle: true, phone: true },
    });
    res.json({ success: true, data: updated, message: "Profile updated" });
  } catch (err) {
    next(err);
  }
});

router.get("/mfa/status", authenticate, authController.getMfaStatus);
router.post("/mfa/setup/init-session", authenticate, authController.initMfaSetup);
router.post(
  "/mfa/setup/confirm-session",
  authenticate,
  validateMfaSetupConfirm,
  authController.confirmMfaSetup,
);
router.post(
  "/mfa/disable",
  authenticate,
  validateMfaDisable,
  authController.disableMfa,
);
router.post(
  "/mfa/backup-codes/regenerate",
  authenticate,
  validateMfaRegenerateBackupCodes,
  authController.regenerateMfaBackupCodes,
);
router.get("/mfa/policy", authenticate, requireAdmin, authController.getMfaPolicy);
router.patch(
  "/mfa/policy",
  authenticate,
  requireAdmin,
  validateMfaPolicyUpdate,
  authController.updateMfaPolicy,
);

router.get("/buyer-team/export", authenticate, requireAdmin, authController.exportBuyerTeam);
router.get("/buyer-team", authenticate, requireAdmin, authController.buyerTeam);
router.post(
  "/buyer-team",
  authenticate,
  requireAdmin,
  validateCreateBuyerTeamMember,
  authController.createBuyerTeamMember,
);
router.patch(
  "/buyer-team/:id/permission",
  authenticate,
  requireAdmin,
  validateUpdateBuyerPermission,
  authController.updateBuyerTeamPermission,
);
router.patch(
  "/buyer-team/:id",
  authenticate,
  requireAdmin,
  validateUpdateBuyerTeamMember,
  authController.updateBuyerTeamMember,
);
router.post(
  "/buyer-team/:id/reset-password",
  authenticate,
  requireAdmin,
  authController.sendBuyerTeamPasswordReset,
);
router.delete(
  "/buyer-team/:id",
  authenticate,
  requireAdmin,
  authController.deactivateBuyerTeamMember,
);

export default router;
