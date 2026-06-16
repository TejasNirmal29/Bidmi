import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requireVendor,
} from "@/middlewares/authMiddleware.mts";
import { clarificationController } from "./controller.mts";
import {
  validateAskClarification,
  validateAnswerClarification,
  validateRfqIdParam,
  validateRfqAndIdParam,
} from "./validation.mts";

const router = Router();

router.post(
  "/rfqs/:rfqId/clarifications",
  authenticate,
  requireVendor,
  validateRfqIdParam,
  validateAskClarification,
  clarificationController.askClarification,
);
router.post(
  "/rfqs/:rfqId/clarifications/:id/answer",
  authenticate,
  requireBuyer,
  validateRfqAndIdParam,
  validateAnswerClarification,
  clarificationController.answerClarification,
);

export default router;
