import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireBuyerOrVendor,
  requireVendor,
  requirePlanFeature,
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
const requireBidFeature = requirePlanFeature("bidSubmission");

router.post(
  "/rfqs/:rfqId/quotations",
  authenticate,
  requireVendor,
  requireBidFeature,
  validateRfqIdParam,
  validateSubmitQuotation,
  quotationController.submitQuotation,
);
router.get(
  "/quotations/:id",
  authenticate,
  requireBuyerOrVendor,
  requireBidFeature,
  validateIdParam,
  quotationController.getQuotation,
);
router.post(
  "/rfqs/:rfqId/quotations/withdraw",
  authenticate,
  requireVendor,
  requireBidFeature,
  validateRfqIdParam,
  validateWithdrawQuotation,
  quotationController.withdrawQuotation,
);
router.post(
  "/rfqs/:rfqId/quotations/documents",
  authenticate,
  requireVendor,
  requireBidFeature,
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
  requireBidFeature,
  validateRfqAndDocIdParam,
  quotationController.deleteDocument,
);
router.put(
  "/rfqs/:rfqId/quotations/documents/:docId/replace",
  authenticate,
  requireVendor,
  requireBidFeature,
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
  requireBidFeature,
  validateVendorQuotationsQuery,
  quotationController.listMyQuotations,
);
router.get(
  "/rfqs/:rfqId/quotations",
  authenticate,
  requireBuyer,
  requireBidFeature,
  validateRfqIdParam,
  quotationController.listByRfq,
);

export default router;
