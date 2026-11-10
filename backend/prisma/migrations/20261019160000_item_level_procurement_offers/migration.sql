ALTER TABLE "iravya_service_request_items"
  ADD COLUMN "supplier_description" TEXT;

CREATE TABLE "iravya_service_item_offers" (
  "id" TEXT NOT NULL,
  "request_item_id" TEXT NOT NULL,
  "tier" "IravyaOfferTier" NOT NULL,
  "price" DECIMAL(15,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "iravya_service_item_offers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "iravya_service_item_offers_request_item_id_fkey"
    FOREIGN KEY ("request_item_id") REFERENCES "iravya_service_request_items"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "iravya_service_item_offers_request_item_id_tier_key"
  ON "iravya_service_item_offers"("request_item_id", "tier");
CREATE INDEX "iravya_service_item_offers_request_item_id_idx"
  ON "iravya_service_item_offers"("request_item_id");
