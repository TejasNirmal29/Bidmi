ALTER TABLE "trial_catalog_entries"
  ADD COLUMN "monthlyRequestLimit" INTEGER;

ALTER TABLE "trial_catalog_entries"
  ADD CONSTRAINT "trial_catalog_entries_monthly_request_limit_check"
  CHECK ("monthlyRequestLimit" IS NULL OR "monthlyRequestLimit" > 0);
