import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requirePermission,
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
  requirePermission("PROCUREMENT_ADMIN"),
  validateAuditLogQuery,
  auditLogController.export,
);
router.get(
  "/audit-logs",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_ADMIN"),
  validateAuditLogQuery,
  auditLogController.list,
);
router.get(
  "/rfqs/:rfqId/audit-logs",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateRfqIdParam,
  auditLogController.listForRfq,
);

export default router;
