CREATE TYPE "IravyaVendorSourcingStatus" AS ENUM ('INVITED', 'SUBMITTED', 'DECLINED', 'AWARDED', 'NOT_SELECTED');

ALTER TYPE "PurchaseOrderOrigin" ADD VALUE 'IRAVYA';

ALTER TABLE "iravya_service_item_offers"
  ADD COLUMN "source_sourcing_id" TEXT;

CREATE TABLE "iravya_vendor_sourcing" (
  "id" TEXT NOT NULL,
  "request_item_id" TEXT NOT NULL,
  "vendor_id" TEXT NOT NULL,
  "invited_by_user_id" TEXT,
  "status" "IravyaVendorSourcingStatus" NOT NULL DEFAULT 'INVITED',
  "unit_price" DECIMAL(15,2),
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "product_details" TEXT,
  "lead_time_days" INTEGER,
  "valid_until" TIMESTAMPTZ(6),
  "vendor_note" TEXT,
  "invited_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "submitted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "iravya_vendor_sourcing_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "iravya_vendor_sourcing_request_item_id_fkey"
    FOREIGN KEY ("request_item_id") REFERENCES "iravya_service_request_items"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "iravya_vendor_sourcing_vendor_id_fkey"
    FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "iravya_vendor_sourcing_invited_by_user_id_fkey"
    FOREIGN KEY ("invited_by_user_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "iravya_vendor_sourcing_request_item_id_vendor_id_key"
  ON "iravya_vendor_sourcing"("request_item_id", "vendor_id");
CREATE INDEX "iravya_vendor_sourcing_vendor_id_status_invited_at_idx"
  ON "iravya_vendor_sourcing"("vendor_id", "status", "invited_at");
CREATE INDEX "iravya_service_item_offers_sourceSourcingId_idx"
  ON "iravya_service_item_offers"("source_sourcing_id");
ALTER TABLE "iravya_service_item_offers"
  ADD CONSTRAINT "iravya_service_item_offers_sourceSourcingId_fkey"
  FOREIGN KEY ("source_sourcing_id") REFERENCES "iravya_vendor_sourcing"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "purchase_orders"
  ADD COLUMN "iravyaRequestId" TEXT,
  ADD COLUMN "iravyaSelectedTier" "IravyaOfferTier";
ALTER TABLE "purchase_orders"
  ADD CONSTRAINT "purchase_orders_iravyaRequestId_fkey"
  FOREIGN KEY ("iravyaRequestId") REFERENCES "iravya_service_requests"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "purchase_orders_iravyaRequestId_idx" ON "purchase_orders"("iravyaRequestId");
ALTER TABLE "purchase_orders" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'INR';
