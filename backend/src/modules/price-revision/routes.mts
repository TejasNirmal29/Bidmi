import { Router } from "express";
import {
  authenticate,
  requireBuyer,
} from "@/middlewares/authMiddleware.mts";
import { priceRevisionController } from "./controller.mts";
import {
  validateRequestPriceRevision,
  validateRfqIdParam,
} from "./validation.mts";

const router = Router();

router.post(
  "/rfqs/:rfqId/price-revisions",
  authenticate,
  requireBuyer,
  validateRfqIdParam,
  validateRequestPriceRevision,
  priceRevisionController.requestRevision,
);

export default router;
