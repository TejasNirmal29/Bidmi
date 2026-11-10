ALTER TABLE "iravya_vendor_sourcing"
  ADD COLUMN "attachments" JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE "iravya_vendor_quote_revisions"
  ADD COLUMN "attachments" JSONB NOT NULL DEFAULT '[]'::jsonb;
