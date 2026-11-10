import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requirePermission,
  requirePlanFeature,
} from "@/middlewares/authMiddleware.mts";
import { auditLogController } from "./controller.mts";
import {
  validateAuditLogQuery,
  validateRfqIdParam,
} from "./validation.mts";

const router = Router();

router.get(
  "/audit-logs/export",
  authenticate,
  requireBuyer,
  requirePlanFeature("auditLogs"),
  requirePermission("PROCUREMENT_ADMIN"),
  validateAuditLogQuery,
  auditLogController.export,
);
router.get(
  "/audit-logs",
  authenticate,
  requireBuyer,
  requirePlanFeature("auditLogs"),
  requirePermission("PROCUREMENT_ADMIN"),
  validateAuditLogQuery,
  auditLogController.list,
);
router.get(
  "/rfqs/:rfqId/audit-logs",
  authenticate,
  requireBuyer,
  requirePlanFeature("auditLogs"),
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateRfqIdParam,
  auditLogController.listForRfq,
);

export default router;
