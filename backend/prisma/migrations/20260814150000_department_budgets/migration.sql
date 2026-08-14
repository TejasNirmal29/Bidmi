-- CreateEnum
CREATE TYPE "BudgetPeriodType" AS ENUM ('YEAR', 'MONTH', 'BOTH');

-- CreateTable
CREATE TABLE "department_budgets" (
    "id" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL DEFAULT 0,
    "periodType" "BudgetPeriodType" NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "department_budgets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "department_budget_lines" (
    "id" TEXT NOT NULL,
    "budgetId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,

    CONSTRAINT "department_budget_lines_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "department_budgets_department_year_month_key" ON "department_budgets"("department", "year", "month");
CREATE INDEX "department_budgets_year_month_idx" ON "department_budgets"("year", "month");
CREATE INDEX "department_budgets_department_idx" ON "department_budgets"("department");
CREATE UNIQUE INDEX "department_budget_lines_budgetId_category_key" ON "department_budget_lines"("budgetId", "category");

ALTER TABLE "department_budget_lines"
  ADD CONSTRAINT "department_budget_lines_budgetId_fkey"
  FOREIGN KEY ("budgetId") REFERENCES "department_budgets"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
