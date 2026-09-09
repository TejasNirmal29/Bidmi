-- Actor User FKs (SetNull). Dry-run before deploy:
--   SELECT count(*) FROM rfq_attachments WHERE "uploadedById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "uploadedById");
--   SELECT count(*) FROM quotation_documents WHERE "uploadedByUserId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "uploadedByUserId");
--   SELECT count(*) FROM purchase_order_documents WHERE "uploadedByUserId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "uploadedByUserId");
--   SELECT count(*) FROM department_budgets WHERE "createdById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "createdById");
--   SELECT count(*) FROM price_revisions WHERE "requestedById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "requestedById");

-- Allow nulls on price_revisions BEFORE clearing orphans.
ALTER TABLE "price_revisions" ALTER COLUMN "requestedById" DROP NOT NULL;

UPDATE "rfq_attachments"
SET "uploadedById" = NULL
WHERE "uploadedById" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "users" u WHERE u.id = "uploadedById");

UPDATE "quotation_documents"
SET "uploadedByUserId" = NULL
WHERE "uploadedByUserId" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "users" u WHERE u.id = "uploadedByUserId");

UPDATE "purchase_order_documents"
SET "uploadedByUserId" = NULL
WHERE "uploadedByUserId" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "users" u WHERE u.id = "uploadedByUserId");

UPDATE "department_budgets"
SET "createdById" = NULL
WHERE "createdById" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "users" u WHERE u.id = "createdById");

UPDATE "price_revisions"
SET "requestedById" = NULL
WHERE "requestedById" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "users" u WHERE u.id = "requestedById");

ALTER TABLE "rfq_attachments" DROP CONSTRAINT IF EXISTS "rfq_attachments_uploadedById_fkey";
ALTER TABLE "rfq_attachments"
  ADD CONSTRAINT "rfq_attachments_uploadedById_fkey"
  FOREIGN KEY ("uploadedById") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "quotation_documents" DROP CONSTRAINT IF EXISTS "quotation_documents_uploadedByUserId_fkey";
ALTER TABLE "quotation_documents"
  ADD CONSTRAINT "quotation_documents_uploadedByUserId_fkey"
  FOREIGN KEY ("uploadedByUserId") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "purchase_order_documents" DROP CONSTRAINT IF EXISTS "purchase_order_documents_uploadedByUserId_fkey";
ALTER TABLE "purchase_order_documents"
  ADD CONSTRAINT "purchase_order_documents_uploadedByUserId_fkey"
  FOREIGN KEY ("uploadedByUserId") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "department_budgets" DROP CONSTRAINT IF EXISTS "department_budgets_createdById_fkey";
ALTER TABLE "department_budgets"
  ADD CONSTRAINT "department_budgets_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "price_revisions" DROP CONSTRAINT IF EXISTS "price_revisions_requestedById_fkey";
ALTER TABLE "price_revisions"
  ADD CONSTRAINT "price_revisions_requestedById_fkey"
  FOREIGN KEY ("requestedById") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "rfq_attachments_uploadedById_idx" ON "rfq_attachments"("uploadedById");
CREATE INDEX IF NOT EXISTS "purchase_order_documents_uploadedByUserId_idx" ON "purchase_order_documents"("uploadedByUserId");
CREATE INDEX IF NOT EXISTS "department_budgets_createdById_idx" ON "department_budgets"("createdById");
CREATE INDEX IF NOT EXISTS "price_revisions_requestedById_idx" ON "price_revisions"("requestedById");
