import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireVendor,
  requirePermission,
} from "@/middlewares/authMiddleware.mts";
import { reportsController } from "./controller.mts";
import { validateReportQuery } from "./validation.mts";

const router = Router();

router.get(
  "/reports/buyer/export",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateReportQuery,
  reportsController.exportBuyerReport,
);

router.get(
  "/reports/vendor/export",
  authenticate,
  requireVendor,
  validateReportQuery,
  reportsController.exportVendorReport,
);

router.get(
  "/reports/buyer",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateReportQuery,
  reportsController.getBuyerReport,
);

router.get(
  "/reports/vendor",
  authenticate,
  requireVendor,
  validateReportQuery,
  reportsController.getVendorReport,
);

export default router;
