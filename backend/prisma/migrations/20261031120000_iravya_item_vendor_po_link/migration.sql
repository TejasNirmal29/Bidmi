ALTER TABLE "iravya_service_request_items"
  ADD COLUMN "fulfillment_vendor_id" TEXT,
  ADD COLUMN "vendor_purchase_unit_price" DECIMAL(15,2),
  ADD COLUMN "vendor_purchase_gst_percent" DECIMAL(5,2),
  ADD COLUMN "vendor_purchase_currency" TEXT;

ALTER TABLE "iravya_service_request_items"
  ADD CONSTRAINT "iravya_service_request_items_fulfillment_vendor_id_fkey"
    FOREIGN KEY ("fulfillment_vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "iravya_service_request_items_vendor_purchase_values_check"
    CHECK (
      ("fulfillment_vendor_id" IS NULL AND "vendor_purchase_unit_price" IS NULL AND "vendor_purchase_gst_percent" IS NULL AND "vendor_purchase_currency" IS NULL)
      OR
      ("fulfillment_vendor_id" IS NOT NULL AND "vendor_purchase_unit_price" IS NOT NULL AND "vendor_purchase_unit_price" > 0 AND "vendor_purchase_gst_percent" IS NOT NULL AND "vendor_purchase_gst_percent" BETWEEN 0 AND 100 AND "vendor_purchase_currency" IS NOT NULL AND length("vendor_purchase_currency") = 3)
    );

CREATE INDEX "iravya_service_request_items_fulfillment_vendor_id_idx"
  ON "iravya_service_request_items"("fulfillment_vendor_id");
