-- Durable idempotency ledger for application-dispatched Razorpay Test Mode
-- mutations. Dashboard/operator actions are intentionally not synthesized
-- into this application-owned ledger.
CREATE TABLE IF NOT EXISTS "billing_external_test_mutation_intents" (
  "manifest_ref" TEXT NOT NULL,
  "operation_kind" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "plan_id" TEXT,
  "exposure_minor" BIGINT NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "billing_external_test_mutation_intents_pkey"
    PRIMARY KEY ("manifest_ref", "operation_kind", "idempotency_key")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'billing_external_test_mutation_intents'::regclass
      AND conname = 'billing_external_test_mutation_intents_exposure_nonnegative'
  ) THEN
    ALTER TABLE "billing_external_test_mutation_intents"
      ADD CONSTRAINT "billing_external_test_mutation_intents_exposure_nonnegative"
      CHECK ("exposure_minor" >= 0);
  END IF;
END $$;
