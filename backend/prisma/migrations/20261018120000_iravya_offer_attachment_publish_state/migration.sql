ALTER TABLE "iravya_service_offer_attachments"
ADD COLUMN "published_at" TIMESTAMPTZ(6);

-- Preserve buyer visibility for files already present before publication gating.
UPDATE "iravya_service_offer_attachments"
SET "published_at" = CURRENT_TIMESTAMP;
