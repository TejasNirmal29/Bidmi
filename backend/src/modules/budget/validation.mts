import { validate } from "@/lib/validator.mts";
import { BudgetListQueryDto, UpsertBudgetDto } from "./dto.mts";

export const validateBudgetListQuery = validate(BudgetListQueryDto, "query");
export const validateUpsertBudget = validate(UpsertBudgetDto);
