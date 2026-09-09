-- Drop orphan submitter/approver ids before adding FKs.
UPDATE "purchase_orders" SET "submittedByUserId" = NULL
WHERE "submittedByUserId" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "users" u WHERE u.id = "purchase_orders"."submittedByUserId");

UPDATE "purchase_orders" SET "approvedByUserId" = NULL
WHERE "approvedByUserId" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "users" u WHERE u.id = "purchase_orders"."approvedByUserId");

ALTER TABLE "purchase_orders" DROP CONSTRAINT IF EXISTS "purchase_orders_submittedByUserId_fkey";
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_submittedByUserId_fkey"
  FOREIGN KEY ("submittedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "purchase_orders" DROP CONSTRAINT IF EXISTS "purchase_orders_approvedByUserId_fkey";
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_approvedByUserId_fkey"
  FOREIGN KEY ("approvedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "purchase_orders_submittedByUserId_idx"
  ON "purchase_orders"("submittedByUserId");
CREATE INDEX IF NOT EXISTS "purchase_orders_approvedByUserId_idx"
  ON "purchase_orders"("approvedByUserId");

-- One SPEND row per PO (idempotent issue).
CREATE UNIQUE INDEX IF NOT EXISTS "budget_transactions_po_spend_unique"
  ON "budget_transactions"("purchaseOrderId")
  WHERE type = 'SPEND' AND "purchaseOrderId" IS NOT NULL;
