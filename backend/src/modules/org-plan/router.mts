import { Router } from "express";
import {
  authenticate,
  requireBuyer,
} from "@/middlewares/authMiddleware.mts";
import { orgPlanController } from "./controller.mts";

const router = Router();

router.use(authenticate, requireBuyer);

router.get("/", orgPlanController.getUsage);
router.get("", orgPlanController.getUsage);

export default router;
