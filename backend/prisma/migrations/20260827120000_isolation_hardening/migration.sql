-- Isolation hardening: BudgetTransaction org scoping, GST/PAN uniques, line uniques, indexes.

-- 1) Budget transactions: denormalized organizationId
ALTER TABLE "budget_transactions" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;

UPDATE "budget_transactions" bt
SET "organizationId" = db."organizationId"
FROM "department_budget_lines" dbl
JOIN "department_budgets" db ON db."id" = dbl."budgetId"
WHERE bt."budgetLineId" = dbl."id"
  AND (bt."organizationId" IS NULL OR bt."organizationId" = '');

UPDATE "budget_transactions" bt
SET "organizationId" = po."organizationId"
FROM "purchase_orders" po
WHERE bt."purchaseOrderId" = po."id"
  AND (bt."organizationId" IS NULL OR bt."organizationId" = '');

UPDATE "budget_transactions" bt
SET "organizationId" = r."organizationId"
FROM "rfqs" r
WHERE bt."rfqId" = r."id"
  AND (bt."organizationId" IS NULL OR bt."organizationId" = '');

-- Fallback for any orphan rows still null
UPDATE "budget_transactions"
SET "organizationId" = (SELECT "id" FROM "organizations" WHERE "slug" = 'default' LIMIT 1)
WHERE "organizationId" IS NULL;

ALTER TABLE "budget_transactions" ALTER COLUMN "organizationId" SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'budget_transactions_organizationId_fkey'
  ) THEN
    ALTER TABLE "budget_transactions"
      ADD CONSTRAINT "budget_transactions_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "budget_transactions_organizationId_idx"
  ON "budget_transactions"("organizationId");
CREATE INDEX IF NOT EXISTS "budget_transactions_organizationId_occurredAt_idx"
  ON "budget_transactions"("organizationId", "occurredAt");

-- 2) Org-scoped GST / PAN (partial — allow multiple NULLs)
CREATE UNIQUE INDEX IF NOT EXISTS "vendors_organizationId_gstNumber_key"
  ON "vendors"("organizationId", "gstNumber")
  WHERE "gstNumber" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "vendors_organizationId_panNumber_key"
  ON "vendors"("organizationId", "panNumber")
  WHERE "panNumber" IS NOT NULL;

-- 3) Platform email partial unique (re-assert; may already exist from saas migration)
CREATE UNIQUE INDEX IF NOT EXISTS "users_platform_email_key"
  ON "users"("email")
  WHERE "organizationId" IS NULL;

-- 4) Line integrity
DELETE FROM "quotation_lines" a
  USING "quotation_lines" b
WHERE a."id" > b."id"
  AND a."quotationId" = b."quotationId"
  AND a."rfqLineItemId" = b."rfqLineItemId";

CREATE UNIQUE INDEX IF NOT EXISTS "quotation_lines_quotationId_rfqLineItemId_key"
  ON "quotation_lines"("quotationId", "rfqLineItemId");

DELETE FROM "rfq_line_items" a
  USING "rfq_line_items" b
WHERE a."id" > b."id"
  AND a."rfqId" = b."rfqId"
  AND a."lineCode" = b."lineCode";

CREATE UNIQUE INDEX IF NOT EXISTS "rfq_line_items_rfqId_lineCode_key"
  ON "rfq_line_items"("rfqId", "lineCode");

-- 5) Hot-path tenant indexes
CREATE INDEX IF NOT EXISTS "vendors_organizationId_status_idx"
  ON "vendors"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "vendors_organizationId_verificationStatus_idx"
  ON "vendors"("organizationId", "verificationStatus");
CREATE INDEX IF NOT EXISTS "quotations_organizationId_status_idx"
  ON "quotations"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "quotations_organizationId_vendorId_idx"
  ON "quotations"("organizationId", "vendorId");
CREATE INDEX IF NOT EXISTS "negotiations_organizationId_status_idx"
  ON "negotiations"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "price_revisions_status_respondBy_idx"
  ON "price_revisions"("status", "respondBy");
