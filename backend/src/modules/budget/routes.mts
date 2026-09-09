import { Router } from "express";
import {
  authenticate,
  requireBuyer,
  requirePermission,
  requirePlanFeature,
} from "@/middlewares/authMiddleware.mts";
import { validateIdParam } from "@/modules/rfq/validation.mts";
import { budgetController } from "./controller.mts";
import {
  validateBudgetListQuery,
  validateBudgetTransactionListQuery,
  validateUpsertBudget,
} from "./validation.mts";

const router = Router();

router.use(authenticate, requireBuyer, requirePlanFeature("budget"));

router.get(
  "/budgets",
  validateBudgetListQuery,
  budgetController.list,
);
router.post(
  "/budgets",
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateUpsertBudget,
  budgetController.create,
);
router.get(
  "/budgets/transactions",
  validateBudgetTransactionListQuery,
  budgetController.transactions,
);
router.patch(
  "/budgets/:id",
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  validateIdParam,
  validateUpsertBudget,
  budgetController.update,
);
router.delete(
  "/budgets/:id",
  requirePermission("PROCUREMENT_ADMIN"),
  validateIdParam,
  budgetController.remove,
);
router.get(
  "/budgets/:id/summary",
  validateIdParam,
  budgetController.summary,
);

export default router;
