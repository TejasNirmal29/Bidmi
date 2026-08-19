import { validate } from "@/lib/validator.mts";
import {
  BudgetListQueryDto,
  BudgetTransactionListQueryDto,
  UpsertBudgetDto,
} from "./dto.mts";

export const validateBudgetListQuery = validate(BudgetListQueryDto, "query");
export const validateBudgetTransactionListQuery = validate(
  BudgetTransactionListQueryDto,
  "query",
);
export const validateUpsertBudget = validate(UpsertBudgetDto);
