import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requirePermission,
} from "@/middlewares/authMiddleware.mts";
import { validateIdParam } from "@/modules/rfq/validation.mts";
import { budgetController } from "./controller.mts";
import {
  validateBudgetListQuery,
  validateBudgetTransactionListQuery,
  validateUpsertBudget,
} from "./validation.mts";

const router = Router();

router.get(
  "/budgets",
  authenticate,
  requireBuyer,
  validateBudgetListQuery,
  budgetController.list,
);
router.post(
  "/budgets",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateUpsertBudget,
  budgetController.create,
);
router.get(
  "/budgets/transactions",
  authenticate,
  requireBuyer,
  validateBudgetTransactionListQuery,
  budgetController.transactions,
);
router.patch(
  "/budgets/:id",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateIdParam,
  validateUpsertBudget,
  budgetController.update,
);
router.delete(
  "/budgets/:id",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_ADMIN"),
  validateIdParam,
  budgetController.remove,
);
router.get(
  "/budgets/:id/summary",
  authenticate,
  requireBuyer,
  validateIdParam,
  budgetController.summary,
);

export default router;
