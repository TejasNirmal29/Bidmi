-- CreateEnum
CREATE TYPE "BudgetTransactionType" AS ENUM ('COMMIT', 'SPEND', 'RELEASE');

-- AlterTable
ALTER TABLE "purchase_orders" ADD COLUMN "budgetLineId" TEXT,
ADD COLUMN "budgetCommittedAt" TIMESTAMP(3),
ADD COLUMN "budgetSpentAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "budget_transactions" (
    "id" TEXT NOT NULL,
    "budgetLineId" TEXT NOT NULL,
    "purchaseOrderId" TEXT,
    "rfqId" TEXT,
    "type" "BudgetTransactionType" NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "department" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "performedByUserId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "budget_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "budget_transactions_budgetLineId_idx" ON "budget_transactions"("budgetLineId");

-- CreateIndex
CREATE INDEX "budget_transactions_purchaseOrderId_idx" ON "budget_transactions"("purchaseOrderId");

-- CreateIndex
CREATE INDEX "budget_transactions_rfqId_idx" ON "budget_transactions"("rfqId");

-- CreateIndex
CREATE INDEX "budget_transactions_department_year_month_idx" ON "budget_transactions"("department", "year", "month");

-- CreateIndex
CREATE INDEX "budget_transactions_type_idx" ON "budget_transactions"("type");

-- CreateIndex
CREATE INDEX "budget_transactions_occurredAt_idx" ON "budget_transactions"("occurredAt");

-- CreateIndex
CREATE INDEX "purchase_orders_budgetLineId_idx" ON "purchase_orders"("budgetLineId");

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_budgetLineId_fkey" FOREIGN KEY ("budgetLineId") REFERENCES "department_budget_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_budgetLineId_fkey" FOREIGN KEY ("budgetLineId") REFERENCES "department_budget_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "purchase_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "rfqs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_performedByUserId_fkey" FOREIGN KEY ("performedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
