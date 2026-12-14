ALTER TABLE "organizations"
  ADD COLUMN "platformAccessUntil" TIMESTAMPTZ(3);

COMMENT ON COLUMN "organizations"."platformAccessUntil" IS
  'Expiry for Platform Admin provisioned trial or offline access; enforced alongside buyer billing entitlements.';
