BEGIN;

-- A distinct, loopback-only provider-adapter execution policy. The existing
-- demonstration quote ledger remains non-authoritative and untouched.
ALTER TABLE billing_upgrade_synthetic_quotes DROP CONSTRAINT "billing_upgrade_synthetic_quotes_executionClass_check";
ALTER TABLE billing_upgrade_synthetic_quotes ADD CONSTRAINT "billing_upgrade_synthetic_quotes_executionClass_check"
  CHECK ("executionClass" IN ('SYNTHETIC_ONLY','RAZORPAY_ADAPTER_MOCK'));

ALTER TABLE billing_upgrade_synthetic_operations DROP CONSTRAINT "billing_upgrade_synthetic_operations_executionClass_check";
ALTER TABLE billing_upgrade_synthetic_operations ADD CONSTRAINT "billing_upgrade_synthetic_operations_executionClass_check"
  CHECK ("executionClass" IN ('SYNTHETIC_ONLY','RAZORPAY_ADAPTER_MOCK'));
ALTER TABLE billing_upgrade_synthetic_operations DROP CONSTRAINT billing_upgrade_synthetic_operations_status_check;
ALTER TABLE billing_upgrade_synthetic_operations ADD CONSTRAINT billing_upgrade_synthetic_operations_status_check
  CHECK (status IN ('ACCEPTED','REPLACEMENT_CREATED','AUTHORIZED','PAYMENT_CAPTURED','SOURCE_CANCELLED','COMPLETED','RECONCILIATION_REQUIRED','FAILED',
    'AWAITING_AUTHORIZATION','AWAITING_PAYMENT','CANCELLATION_PENDING','FINALIZATION_PENDING'));
ALTER TABLE billing_upgrade_synthetic_operations ADD COLUMN "orderId" TEXT;
ALTER TABLE billing_upgrade_synthetic_operations ADD COLUMN "reservationId" TEXT;

ALTER TABLE billing_upgrade_synthetic_provider_steps DROP CONSTRAINT billing_upgrade_synthetic_provider_steps_step_check;
ALTER TABLE billing_upgrade_synthetic_provider_steps ADD CONSTRAINT billing_upgrade_synthetic_provider_steps_step_check
  CHECK (step IN ('REPLACEMENT_CREATE','MANDATE_AUTHORIZATION','COLLECTION','SOURCE_CANCELLATION',
    'DIFFERENTIAL_ORDER_CREATE','DIFFERENTIAL_PAYMENT_VERIFY'));

CREATE TABLE billing_upgrade_razorpay_mock_webhook_events (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  "operationId" TEXT,
  "providerEventId" TEXT NOT NULL,
  event TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING','PROCESSING','PROCESSED','FAILED','QUARANTINED')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  "availableAt" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  "leaseToken" TEXT,
  "leaseExpiresAt" TIMESTAMPTZ(6),
  "lastErrorCode" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  "processedAt" TIMESTAMPTZ(6),
  CONSTRAINT billing_upgrade_razorpay_mock_event_provider_unique UNIQUE ("providerEventId"),
  CONSTRAINT billing_upgrade_razorpay_mock_event_operation_fkey FOREIGN KEY ("operationId")
    REFERENCES billing_upgrade_synthetic_operations(id) ON DELETE RESTRICT
);
CREATE INDEX billing_upgrade_razorpay_mock_event_retry_idx
  ON billing_upgrade_razorpay_mock_webhook_events(status,"availableAt","createdAt");

CREATE OR REPLACE FUNCTION billing_upgrade_synthetic_history_immutable() RETURNS trigger AS $$
BEGIN
  IF OLD.source IN ('SYNTHETIC_UPGRADE','RAZORPAY_MOCK_UPGRADE') THEN
    RAISE EXCEPTION 'upgrade subscription history is immutable';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

COMMIT;
