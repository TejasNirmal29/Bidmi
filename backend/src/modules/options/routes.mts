import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requirePermission,
} from "@/middlewares/authMiddleware.mts";
import { optionsController } from "./controller.mts";
import {
  validateSelectionModesQuery,
  validateVendorSearchQuery,
  validateUpdateRfqLists,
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
router.patch(
  "/options/rfq-lists",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_ADMIN"),
  validateUpdateRfqLists,
  optionsController.updateRfqLists,
);

export default router;
