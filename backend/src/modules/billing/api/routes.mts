import { Router } from "express";
import { authenticate, requireBuyer, requirePermission } from "@/middlewares/authMiddleware.mts";
import asyncHandler from "@/lib/asyncHandler.mts";
import { validate } from "@/lib/validator.mts";
import { billingController } from "./controller.mts";
import { CoreCheckoutDto } from "./checkout.dto.mts";
import { TrialEnrollmentDto } from "./trial-enrollment.dto.mts";
import { BillingCheckoutOperationParams, BillingInvoiceParams, BillingPaginationQuery, CheckoutVerificationDto, EmptyBillingActionDto, PlanChangePreviewDto, PlanChangeRequestParams } from "./billing.dto.mts";

const router = Router();
// Public, read-only catalog contains no organization/customer data or provider credentials.
router.get("/catalog", asyncHandler(billingController.listPublicPlans));
router.use(authenticate, requireBuyer);
router.get("/plans", asyncHandler(billingController.listPlans));
router.get("/usage", asyncHandler(billingController.getUsage));
router.get("/subscription", requirePermission("PROCUREMENT_ADMIN"), validate(BillingPaginationQuery, "query"), asyncHandler(billingController.getSubscription));
router.get("/checkout/:operationId", requirePermission("PROCUREMENT_ADMIN"), validate(BillingCheckoutOperationParams, "params"), asyncHandler(billingController.getCheckoutOperation));
router.post("/checkout/verify", requirePermission("PROCUREMENT_ADMIN"), validate(CheckoutVerificationDto), asyncHandler(billingController.verifyCheckout));
router.get("/payments", requirePermission("PROCUREMENT_ADMIN"), validate(BillingPaginationQuery, "query"), asyncHandler(billingController.listPayments));
router.get("/invoices", requirePermission("PROCUREMENT_ADMIN"), validate(BillingPaginationQuery, "query"), asyncHandler(billingController.listInvoices));
router.get("/invoices/:invoiceId/download", requirePermission("PROCUREMENT_ADMIN"), validate(BillingInvoiceParams, "params"), asyncHandler(billingController.downloadInvoice));
router.get("/subscription/cancellation/preview", requirePermission("PROCUREMENT_ADMIN"), asyncHandler(billingController.previewCancellation));
router.post("/subscription/cancellation", requirePermission("PROCUREMENT_ADMIN"), validate(EmptyBillingActionDto), asyncHandler(billingController.requestCancellation));
router.post("/subscription/change/preview", requirePermission("PROCUREMENT_ADMIN"), validate(PlanChangePreviewDto), asyncHandler(billingController.previewPlanChange));
router.post("/subscription/change", requirePermission("PROCUREMENT_ADMIN"), validate(PlanChangePreviewDto), asyncHandler(billingController.requestPlanChange));
router.get("/subscription/change/pending", requirePermission("PROCUREMENT_ADMIN"), asyncHandler(billingController.getPendingPlanChange));
router.post("/subscription/change/pending/:requestId/withdraw", requirePermission("PROCUREMENT_ADMIN"), validate(PlanChangeRequestParams, "params"), validate(EmptyBillingActionDto), asyncHandler(billingController.withdrawPendingPlanChange));
router.post("/checkout", requirePermission("PROCUREMENT_ADMIN"), validate(CoreCheckoutDto), asyncHandler(billingController.createCoreCheckout));
router.post("/trial", requirePermission("PROCUREMENT_ADMIN"), validate(TrialEnrollmentDto), asyncHandler(billingController.enrollTrial));

export default router;
