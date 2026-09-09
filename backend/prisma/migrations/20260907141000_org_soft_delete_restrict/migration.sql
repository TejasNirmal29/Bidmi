-- Organization soft-delete + Restrict on retention-critical org FKs.
-- EntityCounter and Notification keep ON DELETE CASCADE.
-- AuditLog stays ON DELETE SET NULL.

ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "deletionReason" TEXT;
CREATE INDEX IF NOT EXISTS "organizations_deletedAt_idx" ON "organizations"("deletedAt");

-- users
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_organizationId_fkey";
ALTER TABLE "users"
  ADD CONSTRAINT "users_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- vendors
ALTER TABLE "vendors" DROP CONSTRAINT IF EXISTS "vendors_organizationId_fkey";
ALTER TABLE "vendors"
  ADD CONSTRAINT "vendors_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- rfqs
ALTER TABLE "rfqs" DROP CONSTRAINT IF EXISTS "rfqs_organizationId_fkey";
ALTER TABLE "rfqs"
  ADD CONSTRAINT "rfqs_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- quotations
ALTER TABLE "quotations" DROP CONSTRAINT IF EXISTS "quotations_organizationId_fkey";
ALTER TABLE "quotations"
  ADD CONSTRAINT "quotations_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- negotiations
ALTER TABLE "negotiations" DROP CONSTRAINT IF EXISTS "negotiations_organizationId_fkey";
ALTER TABLE "negotiations"
  ADD CONSTRAINT "negotiations_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- purchase_orders
ALTER TABLE "purchase_orders" DROP CONSTRAINT IF EXISTS "purchase_orders_organizationId_fkey";
ALTER TABLE "purchase_orders"
  ADD CONSTRAINT "purchase_orders_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- department_budgets
ALTER TABLE "department_budgets" DROP CONSTRAINT IF EXISTS "department_budgets_organizationId_fkey";
ALTER TABLE "department_budgets"
  ADD CONSTRAINT "department_budgets_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- budget_transactions
ALTER TABLE "budget_transactions" DROP CONSTRAINT IF EXISTS "budget_transactions_organizationId_fkey";
ALTER TABLE "budget_transactions"
  ADD CONSTRAINT "budget_transactions_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
