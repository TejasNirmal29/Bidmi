ALTER TABLE "iravya_service_request_items"
  DROP CONSTRAINT "iravya_service_request_items_vendor_purchase_values_check",
  ADD CONSTRAINT "iravya_service_request_items_vendor_purchase_values_check"
    CHECK (
      ("fulfillment_vendor_id" IS NULL AND "vendor_purchase_unit_price" IS NULL AND "vendor_purchase_gst_percent" IS NULL AND "vendor_purchase_currency" IS NULL)
      OR
      ("fulfillment_vendor_id" IS NOT NULL AND "vendor_purchase_unit_price" IS NULL AND "vendor_purchase_gst_percent" IS NULL AND "vendor_purchase_currency" IS NULL)
      OR
      ("fulfillment_vendor_id" IS NOT NULL AND "vendor_purchase_unit_price" IS NOT NULL AND "vendor_purchase_unit_price" > 0 AND "vendor_purchase_gst_percent" IS NOT NULL AND "vendor_purchase_gst_percent" BETWEEN 0 AND 100 AND "vendor_purchase_currency" IS NOT NULL AND length("vendor_purchase_currency") = 3)
    );
