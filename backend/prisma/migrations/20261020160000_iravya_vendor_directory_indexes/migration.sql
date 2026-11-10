CREATE INDEX IF NOT EXISTS "vendors_iravya_directory_status_name_idx"
  ON "vendors" ("status", lower("tradingName"), "vendorCode")
  WHERE "isIravyaProcurementOnly" = true;

CREATE INDEX IF NOT EXISTS "vendors_iravya_directory_legal_name_idx"
  ON "vendors" (lower("legalName"))
  WHERE "isIravyaProcurementOnly" = true AND "legalName" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "vendors_iravya_directory_email_idx"
  ON "vendors" (lower("primaryEmail"))
  WHERE "isIravyaProcurementOnly" = true;

CREATE INDEX IF NOT EXISTS "vendors_iravya_directory_categories_gin_idx"
  ON "vendors" USING GIN ("supplyCategories")
  WHERE "isIravyaProcurementOnly" = true;

CREATE INDEX IF NOT EXISTS "vendors_iravya_registry_secondary_email_idx"
  ON "vendors" (lower("secondaryEmail"))
  WHERE "isIravyaProcurementOnly" = true AND "secondaryEmail" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "vendors_iravya_registry_gst_idx"
  ON "vendors" (lower("gstNumber"))
  WHERE "isIravyaProcurementOnly" = true AND "gstNumber" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "vendors_iravya_registry_pan_idx"
  ON "vendors" (lower("panNumber"))
  WHERE "isIravyaProcurementOnly" = true AND "panNumber" IS NOT NULL;
