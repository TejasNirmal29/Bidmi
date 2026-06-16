import { Router } from "express";
import { authenticate, requireBuyer } from "@/middlewares/authMiddleware.mts";
import { optionsController } from "./controller.mts";
import {
  validateSelectionModesQuery,
  validateVendorSearchQuery,
} from "./validation.mts";

const router = Router();

router.get(
  "/options/vendor-selection-modes",
  authenticate,
  requireBuyer,
  validateSelectionModesQuery,
  optionsController.getVendorSelectionModes,
);

router.get(
  "/options/vendors/search",
  authenticate,
  requireBuyer,
  validateVendorSearchQuery,
  optionsController.searchVendors,
);

router.get(
  "/options/rfq-form",
  authenticate,
  requireBuyer,
  optionsController.getRfqFormOptions,
);

export default router;
