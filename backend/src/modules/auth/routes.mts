import { Router } from "express";
import { authController } from "./controller.mts";
import { authenticate } from "@/middlewares/authMiddleware.mts";
import {
  authRateLimit,
  forgotPasswordRateLimit,
  strictRateLimit,
} from "@/middlewares/rate-limit.middleware.mts";
import {
  validateBuyerLogin,
  validateVendorLogin,
  validateAdminLogin,
  validateForgotPassword,
  validateResetPassword,
  validateRefreshToken,
  validateChangePassword,
} from "./validation.mts";

const router = Router();

// ── Public Routes ─────────────────────────────────────────────────────────────
router.post("/buyer/login", authRateLimit, validateBuyerLogin, authController.buyerLogin);
router.post("/vendor/login", authRateLimit, validateVendorLogin, authController.vendorLogin);
router.post("/admin/login", strictRateLimit, validateAdminLogin, authController.adminLogin);

router.post("/refresh-token", authRateLimit, validateRefreshToken, authController.refreshToken);
router.post("/forgot-password", forgotPasswordRateLimit, validateForgotPassword, authController.forgotPassword);
router.post("/reset-password", authRateLimit, validateResetPassword, authController.resetPassword);

// ── Protected Routes (Requires Access Token Integration) ─────────────────────
router.post("/change-password", authenticate, validateChangePassword, authController.changePassword);
router.post("/logout", authenticate, authController.logout);
router.post("/logout-all", authenticate, authController.logoutAllDevices);
router.get("/me", authenticate, authController.me);

export default router;