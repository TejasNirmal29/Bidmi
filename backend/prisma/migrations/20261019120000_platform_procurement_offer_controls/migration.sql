ALTER TABLE "iravya_service_offers"
  ADD COLUMN "show_to_customer" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN "private_note" TEXT;
