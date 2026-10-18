import { Router } from "express";
import rfqRoutes from "@/modules/rfq/routes.mts";
import quotationRoutes from "@/modules/quotation/routes.mts";
import negotiationRoutes from "@/modules/negotiation/routes.mts";
import priceRevisionRoutes from "@/modules/price-revision/routes.mts";
import bidRankingRoutes from "@/modules/bid-ranking/routes.mts";
import purchaseOrderRoutes from "@/modules/purchase-order/routes.mts";
import vendorRoutes from "@/modules/vendor/routes.mts";
import auditRoutes from "@/modules/audit/routes.mts";
import optionsRoutes from "@/modules/options/routes.mts";
import vendorDocumentRoutes from "@/modules/vendor-documents/routes.mts";
import notificationRoutes from "@/modules/notification/routes.mts";
import reportsRoutes from "@/modules/reports/routes.mts";
import budgetRoutes from "@/modules/budget/routes.mts";
import iravyaProcurementRoutes from "@/modules/iravya-procurement/routes.mts";

const router = Router();

// Keep the signed RIPL callbacks before routers that install router-wide
// authentication middleware (for example Audit and Budget).
router.use(iravyaProcurementRoutes);

router.use(rfqRoutes);
router.use(quotationRoutes);
router.use(negotiationRoutes);
router.use(priceRevisionRoutes);
router.use(bidRankingRoutes);
router.use(purchaseOrderRoutes);
router.use(vendorRoutes);
router.use(optionsRoutes);
router.use(vendorDocumentRoutes);
router.use(auditRoutes);
router.use(notificationRoutes);
router.use(reportsRoutes);
router.use(budgetRoutes);

export default router;
