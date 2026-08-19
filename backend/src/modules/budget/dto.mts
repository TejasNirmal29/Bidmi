import { z } from "zod";

export const BudgetListQueryDto = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: z.coerce.number().int().min(0).max(12).optional(),
  department: z.string().trim().max(100).optional(),
});
export type BudgetListQueryDtoType = z.infer<typeof BudgetListQueryDto>;

const budgetLineDto = z.object({
  category: z.string().trim().min(1).max(100),
  amount: z.coerce.number().min(0).max(1_000_000_000_000),
});

export const UpsertBudgetDto = z
  .object({
    department: z.string().trim().min(1).max(100),
    year: z.coerce.number().int().min(2000).max(2100),
    includeMonth: z.boolean(),
    currency: z.string().length(3).default("INR"),
    yearLines: z.array(budgetLineDto).min(1).max(50),
    monthLines: z
      .record(z.string(), z.array(budgetLineDto).max(50))
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.includeMonth) return;
    for (let month = 1; month <= 12; month += 1) {
      const lines = data.monthLines?.[String(month)] ?? [];
      if (!lines.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Fill a budget for month ${month}`,
          path: ["monthLines", String(month)],
        });
      }
    }
  });
export type UpsertBudgetDtoType = z.infer<typeof UpsertBudgetDto>;

export const BudgetTransactionListQueryDto = z.object({
  department: z.string().trim().max(100).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  purchaseOrderId: z.string().cuid().optional(),
  rfqId: z.string().cuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type BudgetTransactionListQueryDtoType = z.infer<
  typeof BudgetTransactionListQueryDto
>;
