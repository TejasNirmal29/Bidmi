import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireVendor,
  requirePermission,
} from "@/middlewares/authMiddleware.mts";
import { bidRankingController } from "./controller.mts";
import {
  validateSaveBidRankings,
  validateUpdateVendorScores,
  validateRejectVendor,
  validateDisqualifyVendor,
  validateOverrideRank,
  validateApproveRankings,
  validatePublishRankings,
  validateRfqIdParam,
  validateVendorIdParam,
} from "./validation.mts";

const router = Router();

router.get(
  "/rfqs/:rfqId/rankings",
  authenticate,
  requireBuyer,
  validateRfqIdParam,
  bidRankingController.getRankings,
);
router.get(
  "/rfqs/:rfqId/evaluation-results",
  authenticate,
  requireBuyer,
  validateRfqIdParam,
  bidRankingController.getEvaluationResults,
);
router.put(
  "/rfqs/:rfqId/rankings",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateRfqIdParam,
  validateSaveBidRankings,
  bidRankingController.saveRankings,
);
router.post(
  "/rfqs/:rfqId/rankings/compute",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateRfqIdParam,
  bidRankingController.computeRankings,
);
router.post(
  "/rfqs/:rfqId/rankings/approve",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_ADMIN"),
  validateRfqIdParam,
  validateApproveRankings,
  bidRankingController.approveRankings,
);
router.post(
  "/rfqs/:rfqId/rankings/publish",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_ADMIN"),
  validateRfqIdParam,
  validatePublishRankings,
  bidRankingController.publishRankings,
);
router.put(
  "/rfqs/:rfqId/vendors/:vendorId/scores",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateVendorIdParam,
  validateUpdateVendorScores,
  bidRankingController.updateVendorScores,
);
router.post(
  "/rfqs/:rfqId/vendors/:vendorId/reject",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_ADMIN"),
  validateVendorIdParam,
  validateRejectVendor,
  bidRankingController.rejectVendor,
);
router.post(
  "/rfqs/:rfqId/vendors/:vendorId/disqualify",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_ADMIN"),
  validateVendorIdParam,
  validateDisqualifyVendor,
  bidRankingController.disqualifyVendor,
);
router.post(
  "/rfqs/:rfqId/vendors/:vendorId/override-rank",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_ADMIN"),
  validateVendorIdParam,
  validateOverrideRank,
  bidRankingController.overrideRank,
);
router.get(
  "/vendor/evaluation-results",
  authenticate,
  requireVendor,
  bidRankingController.listVendorResults,
);
router.get(
  "/vendor/rfqs/:rfqId/evaluation-result",
  authenticate,
  requireVendor,
  validateRfqIdParam,
  bidRankingController.getVendorResult,
);

export default router;
