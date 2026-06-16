import { Router } from "express";
import {
  authenticate,
} from "@/middlewares/authMiddleware.mts";
import { vendorDocumentController } from "./controller.mts";
import {
  validateAddVendorDocument,
  validateVendorDocumentParam,
  validateVendorIdParam,
} from "./validation.mts";

const router = Router();

router.get(
  "/vendors/:vendorId/documents",
  authenticate,
  validateVendorIdParam,
  vendorDocumentController.list,
);

router.post(
  "/vendors/:vendorId/documents",
  authenticate,
  validateVendorIdParam,
  validateAddVendorDocument,
  vendorDocumentController.add,
);

router.delete(
  "/vendors/:vendorId/documents/:id",
  authenticate,
  validateVendorDocumentParam,
  vendorDocumentController.remove,
);

export default router;
