-- Add an explicit product owner to shared provider operation records.
-- Existing operations are retained and classified as BIDMI_CORE.
CREATE TYPE "BillingProduct" AS ENUM ('BIDMI_CORE', 'IRAVYA_PROCUREMENT');

ALTER TABLE "billing_provider_operations"
  ADD COLUMN "product" "BillingProduct" NOT NULL DEFAULT 'BIDMI_CORE';

DROP INDEX "billing_provider_operations_org_type_idempotency_key";
CREATE UNIQUE INDEX "billing_provider_operations_org_product_type_idempotency_key"
  ON "billing_provider_operations"("organizationId", "product", "operationType", "idempotencyKey");
