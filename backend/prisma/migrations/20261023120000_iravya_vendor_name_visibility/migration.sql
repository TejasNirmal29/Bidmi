ALTER TABLE "iravya_procurement_subscriptions"
  ADD COLUMN "allow_vendor_name_visibility" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "iravya_service_item_offers"
  ADD COLUMN "show_vendor_name" BOOLEAN NOT NULL DEFAULT false;
