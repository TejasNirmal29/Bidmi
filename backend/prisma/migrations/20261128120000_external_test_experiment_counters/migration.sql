-- Forward-only migration for durable external Razorpay Test Mode experiment exposure counters
CREATE TABLE IF NOT EXISTS "billing_upgrade_external_test_counters" (
  "manifest_ref" TEXT NOT NULL,
  "plans_created" INTEGER NOT NULL DEFAULT 0,
  "subscriptions_created" INTEGER NOT NULL DEFAULT 0,
  "authorizations_attempted" INTEGER NOT NULL DEFAULT 0,
  "orders_created" INTEGER NOT NULL DEFAULT 0,
  "checkouts_attempted" INTEGER NOT NULL DEFAULT 0,
  "cancellations_created" INTEGER NOT NULL DEFAULT 0,
  "committed_exposure_minor" BIGINT NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "billing_upgrade_external_test_counters_pkey" PRIMARY KEY ("manifest_ref")
);
