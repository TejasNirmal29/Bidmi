-- Draft → approval → send workflow, revisions, line discounts, validity.
ALTER TYPE "PurchaseOrderStatus" ADD VALUE IF NOT EXISTS 'PENDING_APPROVAL';
ALTER TYPE "PurchaseOrderStatus" ADD VALUE IF NOT EXISTS 'APPROVED';
ALTER TYPE "PurchaseOrderStatus" ADD VALUE IF NOT EXISTS 'SUPERSEDED';

ALTER TABLE "purchase_orders"
  ADD COLUMN IF NOT EXISTS "validUntil" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT,
  ADD COLUMN IF NOT EXISTS "submittedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "approvedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "parentPoId" TEXT,
  ADD COLUMN IF NOT EXISTS "revisionNumber" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "amendmentReason" TEXT;

CREATE INDEX IF NOT EXISTS "purchase_orders_parentPoId_idx" ON "purchase_orders"("parentPoId");

DO $$ BEGIN
  ALTER TABLE "purchase_orders"
    ADD CONSTRAINT "purchase_orders_parentPoId_fkey"
    FOREIGN KEY ("parentPoId") REFERENCES "purchase_orders"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "purchase_order_lines"
  ADD COLUMN IF NOT EXISTS "discountPercent" DECIMAL(5, 2) NOT NULL DEFAULT 0;

ALTER TABLE "platform_config"
  ADD COLUMN IF NOT EXISTS "poRequireApproval" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "poApprovalThreshold" DECIMAL(15, 2) NOT NULL DEFAULT 0;
