-- Align Prisma onDelete with 20260831100540_scale_indexes (SET NULL).
-- Idempotent: drops and re-adds the same FKs already present on migrated DBs.
ALTER TABLE "purchase_orders" DROP CONSTRAINT IF EXISTS "purchase_orders_rfqId_fkey";
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_rfqId_fkey"
  FOREIGN KEY ("rfqId") REFERENCES "rfqs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "purchase_orders" DROP CONSTRAINT IF EXISTS "purchase_orders_parentPoId_fkey";
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_parentPoId_fkey"
  FOREIGN KEY ("parentPoId") REFERENCES "purchase_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "submittedByUserId" TEXT;
