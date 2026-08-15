-- Live (bid) vs filed historical POs, optional RFQ, and PDF header/footer branding.
CREATE TYPE "PurchaseOrderOrigin" AS ENUM ('LIVE', 'LEGACY');

ALTER TABLE "purchase_orders"
  ADD COLUMN IF NOT EXISTS "origin" "PurchaseOrderOrigin" NOT NULL DEFAULT 'LIVE';

ALTER TABLE "purchase_orders"
  ALTER COLUMN "rfqId" DROP NOT NULL;

ALTER TABLE "platform_config"
  ADD COLUMN IF NOT EXISTS "poLetterheadUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "poFooterImageUrl" TEXT;

CREATE INDEX IF NOT EXISTS "purchase_orders_origin_idx" ON "purchase_orders"("origin");
