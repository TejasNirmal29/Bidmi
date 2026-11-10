-- Additive Core lifecycle recovery reference. Existing created provider objects
-- remain in providerObjectId; targetProviderObjectId identifies objects acted on.
ALTER TABLE "billing_provider_operations"
  ADD COLUMN "targetProviderObjectId" TEXT;

CREATE INDEX "billing_provider_operations_target_object_idx"
  ON "billing_provider_operations" ("providerMode", "targetProviderObjectId")
  WHERE "targetProviderObjectId" IS NOT NULL;
