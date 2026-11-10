ALTER TABLE "iravya_vendor_sourcing"
  ADD COLUMN "quantity_offered" DECIMAL(12,3) NOT NULL DEFAULT 0,
  ADD COLUMN "discount_amount" DECIMAL(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN "shipping_amount" DECIMAL(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN "delivery_date" TIMESTAMPTZ(6),
  ADD COLUMN "revision_number" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "iravya_vendor_quote_revisions" (
  "id" TEXT NOT NULL,
  "sourcing_id" TEXT NOT NULL,
  "revision_number" INTEGER NOT NULL,
  "unit_price" DECIMAL(15,2) NOT NULL,
  "quantity_offered" DECIMAL(12,3) NOT NULL,
  "discount_amount" DECIMAL(15,2) NOT NULL DEFAULT 0,
  "shipping_amount" DECIMAL(15,2) NOT NULL DEFAULT 0,
  "gst_percent" DECIMAL(5,2) NOT NULL,
  "currency" TEXT NOT NULL,
  "product_details" TEXT NOT NULL,
  "lead_time_days" INTEGER,
  "delivery_date" TIMESTAMPTZ(6),
  "valid_until" TIMESTAMPTZ(6),
  "vendor_note" TEXT,
  "submitted_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "iravya_vendor_quote_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "iravya_vendor_quote_revisions_sourcing_id_fkey"
    FOREIGN KEY ("sourcing_id") REFERENCES "iravya_vendor_sourcing"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "iravya_vendor_quote_revisions_revision_number_check" CHECK ("revision_number" > 0),
  CONSTRAINT "iravya_vendor_quote_revisions_quantity_check" CHECK ("quantity_offered" > 0),
  CONSTRAINT "iravya_vendor_quote_revisions_discount_check" CHECK ("discount_amount" >= 0),
  CONSTRAINT "iravya_vendor_quote_revisions_shipping_check" CHECK ("shipping_amount" >= 0)
);
CREATE UNIQUE INDEX "iravya_vendor_quote_revisions_sourcing_id_revision_number_key"
  ON "iravya_vendor_quote_revisions"("sourcing_id", "revision_number");
CREATE INDEX "iravya_vendor_quote_revisions_sourcing_id_submitted_at_idx"
  ON "iravya_vendor_quote_revisions"("sourcing_id", "submitted_at");
