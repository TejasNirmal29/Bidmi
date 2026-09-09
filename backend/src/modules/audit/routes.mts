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

router.use(authenticate, requireBuyer, requirePlanFeature("auditLogs"));

router.get(
  "/audit-logs/export",
  requirePermission("PROCUREMENT_ADMIN"),
  validateAuditLogQuery,
  auditLogController.export,
);
router.get(
  "/audit-logs",
  requirePermission("PROCUREMENT_ADMIN"),
  validateAuditLogQuery,
  auditLogController.list,
);
router.get(
  "/rfqs/:rfqId/audit-logs",
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateRfqIdParam,
  auditLogController.listForRfq,
);

export default router;
