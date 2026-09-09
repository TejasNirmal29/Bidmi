import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireVendor,
  requirePermission,
  requirePlanFeature,
} from "@/middlewares/authMiddleware.mts";
import { reportsController } from "./controller.mts";
import { validateReportQuery } from "./validation.mts";

const router = Router();

router.get(
  "/reports/buyer/export",
  authenticate,
  requireBuyer,
  requirePlanFeature("advancedAnalytics"),
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateReportQuery,
  reportsController.exportBuyerReport,
);

router.get(
  "/reports/vendor/export",
  authenticate,
  requireVendor,
  requirePlanFeature("advancedAnalytics"),
  validateReportQuery,
  reportsController.exportVendorReport,
);

router.get(
  "/reports/buyer",
  authenticate,
  requireBuyer,
  requirePlanFeature("advancedAnalytics"),
  requirePermission("PROCUREMENT_STAFF", "VIEWER"),
  validateReportQuery,
  reportsController.getBuyerReport,
);

router.get(
  "/reports/vendor",
  authenticate,
  requireVendor,
  requirePlanFeature("advancedAnalytics"),
  validateReportQuery,
  reportsController.getVendorReport,
);

export default router;
