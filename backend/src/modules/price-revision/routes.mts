import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireVendor,
} from "@/middlewares/authMiddleware.mts";
import { priceRevisionController } from "./controller.mts";
import {
  validateRequestPriceRevision,
  validateRfqIdParam,
  validatePriceRevisionParam,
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

router.post(
  "/rfqs/:rfqId/price-revisions/:revisionId/accept",
  authenticate,
  requireVendor,
  validatePriceRevisionParam,
  priceRevisionController.acceptOffer,
);

router.post(
  "/rfqs/:rfqId/price-revisions/:revisionId/decline",
  authenticate,
  requireVendor,
  validatePriceRevisionParam,
  priceRevisionController.declineOffer,
);

export default router;
