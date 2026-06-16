import { Router } from "express";
import { authenticate, requireBuyer } from "@/middlewares/authMiddleware.mts";
import { approvalController } from "./controller.mts";

const router = Router();

router.get(
  "/approvals/pending",
  authenticate,
  requireBuyer,
  approvalController.listPending,
);
router.get(
  "/approvals/summary",
  authenticate,
  requireBuyer,
  approvalController.summary,
);

export default router;
