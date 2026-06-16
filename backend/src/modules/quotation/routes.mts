import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireVendor,
} from "@/middlewares/authMiddleware.mts";
import {
  optionalUploadMiddleware,
  mergeUploadedDocumentUrl,
} from "@/middlewares/upload.mts";
import { quotationController } from "./controller.mts";
import {
  validateSubmitQuotation,
  validateWithdrawQuotation,
  validateAddQuotationDocument,
  validateReplaceQuotationDocument,
  validateVendorQuotationsQuery,
  validateRfqIdParam,
  validateRfqAndDocIdParam,
  validateIdParam,
} from "./validation.mts";

const router = Router();

router.post(
  "/rfqs/:rfqId/quotations",
  authenticate,
  requireVendor,
  validateRfqIdParam,
  validateSubmitQuotation,
  quotationController.submitQuotation,
);
router.get(
  "/quotations/:id",
  authenticate,
  validateIdParam,
  quotationController.getQuotation,
);
router.post(
  "/rfqs/:rfqId/quotations/withdraw",
  authenticate,
  requireVendor,
  validateRfqIdParam,
  validateWithdrawQuotation,
  quotationController.withdrawQuotation,
);
router.post(
  "/rfqs/:rfqId/quotations/documents",
  authenticate,
  requireVendor,
  validateRfqIdParam,
  optionalUploadMiddleware("quotation"),
  mergeUploadedDocumentUrl,
  validateAddQuotationDocument,
  quotationController.addDocument,
);
router.delete(
  "/rfqs/:rfqId/quotations/documents/:docId",
  authenticate,
  requireVendor,
  validateRfqAndDocIdParam,
  quotationController.deleteDocument,
);
router.put(
  "/rfqs/:rfqId/quotations/documents/:docId/replace",
  authenticate,
  requireVendor,
  validateRfqAndDocIdParam,
  optionalUploadMiddleware("quotation"),
  mergeUploadedDocumentUrl,
  validateReplaceQuotationDocument,
  quotationController.replaceDocument,
);
router.get(
  "/vendor/quotations",
  authenticate,
  requireVendor,
  validateVendorQuotationsQuery,
  quotationController.listMyQuotations,
);
router.get(
  "/rfqs/:rfqId/quotations",
  authenticate,
  requireBuyer,
  validateRfqIdParam,
  quotationController.listByRfq,
);

export default router;
