-- Explicitly synthetic-only, tenant-scoped vertical-slice ledger.
-- This is separate from billing_upgrade_quotes; demo-only constraints remain intact.
BEGIN;

CREATE TABLE billing_upgrade_synthetic_quotes (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  "subscriptionId" TEXT NOT NULL,
  "sourcePlanPriceId" TEXT NOT NULL REFERENCES plan_prices(id) ON DELETE RESTRICT,
  "destinationPlanPriceId" TEXT NOT NULL REFERENCES plan_prices(id) ON DELETE RESTRICT,
  "sourcePaymentTransactionId" TEXT NOT NULL,
  "sourcePaymentProviderId" TEXT NOT NULL,
  "sourceCapturedAt" TIMESTAMPTZ(6) NOT NULL,
  "sourcePaidMinor" INTEGER NOT NULL CHECK ("sourcePaidMinor" > 0),
  "sourceCreditMinor" INTEGER NOT NULL CHECK ("sourceCreditMinor" >= 0),
  "destinationPriceMinor" INTEGER NOT NULL CHECK ("destinationPriceMinor" > 0),
  "destinationRemainderMinor" INTEGER NOT NULL CHECK ("destinationRemainderMinor" >= 0),
  "payableMinor" INTEGER NOT NULL CHECK ("payableMinor" >= 0),
  currency TEXT NOT NULL CHECK (currency = 'INR'),
  "periodStart" TIMESTAMPTZ(6) NOT NULL,
  "periodEnd" TIMESTAMPTZ(6) NOT NULL,
  "renewalAt" TIMESTAMPTZ(6) NOT NULL,
  "remainingCycles" INTEGER NOT NULL CHECK ("remainingCycles" >= 0),
  "quoteFingerprint" TEXT NOT NULL,
  "policyVersion" TEXT NOT NULL,
  "executionClass" TEXT NOT NULL CHECK ("executionClass" = 'SYNTHETIC_ONLY'),
  "idempotencyKey" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(6) NOT NULL,
  snapshot JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT billing_upgrade_synthetic_quote_scope_unique UNIQUE (id, "organizationId"),
  CONSTRAINT billing_upgrade_synthetic_quote_subscription_fkey FOREIGN KEY ("subscriptionId", "organizationId")
    REFERENCES organization_subscriptions(id, "organizationId") ON DELETE RESTRICT,
  CONSTRAINT billing_upgrade_synthetic_quote_payment_fkey FOREIGN KEY ("sourcePaymentTransactionId", "organizationId")
    REFERENCES payment_transactions(id, "organizationId") ON DELETE RESTRICT,
  CONSTRAINT billing_upgrade_synthetic_quote_period_check CHECK ("periodEnd" > "periodStart" AND "renewalAt" = "periodEnd"),
  CONSTRAINT billing_upgrade_synthetic_quote_time_check CHECK ("expiresAt" > "createdAt")
);
CREATE UNIQUE INDEX billing_upgrade_synthetic_quote_idempotency_idx
  ON billing_upgrade_synthetic_quotes("organizationId", "idempotencyKey");
CREATE INDEX billing_upgrade_synthetic_quote_lookup_idx
  ON billing_upgrade_synthetic_quotes("organizationId", "subscriptionId", "createdAt" DESC);

CREATE FUNCTION billing_upgrade_synthetic_quote_immutable() RETURNS trigger AS $$
BEGIN
  IF OLD.id IS DISTINCT FROM NEW.id OR OLD."organizationId" IS DISTINCT FROM NEW."organizationId" OR
     OLD."subscriptionId" IS DISTINCT FROM NEW."subscriptionId" OR OLD."sourcePlanPriceId" IS DISTINCT FROM NEW."sourcePlanPriceId" OR
     OLD."destinationPlanPriceId" IS DISTINCT FROM NEW."destinationPlanPriceId" OR
     OLD."sourcePaymentTransactionId" IS DISTINCT FROM NEW."sourcePaymentTransactionId" OR
     OLD."sourcePaymentProviderId" IS DISTINCT FROM NEW."sourcePaymentProviderId" OR
     OLD."sourceCapturedAt" IS DISTINCT FROM NEW."sourceCapturedAt" OR OLD."sourcePaidMinor" IS DISTINCT FROM NEW."sourcePaidMinor" OR
     OLD."sourceCreditMinor" IS DISTINCT FROM NEW."sourceCreditMinor" OR OLD."destinationPriceMinor" IS DISTINCT FROM NEW."destinationPriceMinor" OR
     OLD."destinationRemainderMinor" IS DISTINCT FROM NEW."destinationRemainderMinor" OR OLD."payableMinor" IS DISTINCT FROM NEW."payableMinor" OR
     OLD.currency IS DISTINCT FROM NEW.currency OR OLD."periodStart" IS DISTINCT FROM NEW."periodStart" OR
     OLD."periodEnd" IS DISTINCT FROM NEW."periodEnd" OR OLD."renewalAt" IS DISTINCT FROM NEW."renewalAt" OR
     OLD."remainingCycles" IS DISTINCT FROM NEW."remainingCycles" OR OLD."quoteFingerprint" IS DISTINCT FROM NEW."quoteFingerprint" OR
     OLD."policyVersion" IS DISTINCT FROM NEW."policyVersion" OR OLD."executionClass" IS DISTINCT FROM NEW."executionClass" OR
     OLD."idempotencyKey" IS DISTINCT FROM NEW."idempotencyKey" OR OLD."expiresAt" IS DISTINCT FROM NEW."expiresAt" OR
     OLD.snapshot IS DISTINCT FROM NEW.snapshot OR OLD."createdAt" IS DISTINCT FROM NEW."createdAt" THEN
    RAISE EXCEPTION 'synthetic upgrade quote is immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER billing_upgrade_synthetic_quote_immutable_trigger
  BEFORE UPDATE OR DELETE ON billing_upgrade_synthetic_quotes FOR EACH ROW EXECUTE FUNCTION billing_upgrade_synthetic_quote_immutable();

CREATE TABLE billing_upgrade_synthetic_consents (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  "quoteFingerprint" TEXT NOT NULL,
  "consentVersion" TEXT NOT NULL,
  "consentSnapshot" JSONB NOT NULL,
  "consentedAt" TIMESTAMPTZ(6) NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  CONSTRAINT billing_upgrade_synthetic_consent_quote_fkey FOREIGN KEY ("quoteId", "organizationId")
    REFERENCES billing_upgrade_synthetic_quotes(id, "organizationId") ON DELETE RESTRICT
);
CREATE UNIQUE INDEX billing_upgrade_synthetic_consent_quote_unique ON billing_upgrade_synthetic_consents("organizationId", "quoteId");
CREATE UNIQUE INDEX billing_upgrade_synthetic_consent_idempotency_unique ON billing_upgrade_synthetic_consents("organizationId", "idempotencyKey");

CREATE TABLE billing_upgrade_synthetic_operations (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('ACCEPTED','REPLACEMENT_CREATED','AUTHORIZED','PAYMENT_CAPTURED','SOURCE_CANCELLED','COMPLETED','RECONCILIATION_REQUIRED','FAILED')),
  "executionClass" TEXT NOT NULL CHECK ("executionClass" = 'SYNTHETIC_ONLY'),
  "idempotencyKey" TEXT NOT NULL,
  "expectedSubscriptionVersion" INTEGER NOT NULL,
  "replacementSubscriptionId" TEXT,
  "paymentId" TEXT,
  "invoiceId" TEXT,
  "leaseToken" TEXT,
  "leaseExpiresAt" TIMESTAMPTZ(6),
  "fencingGeneration" BIGINT NOT NULL DEFAULT 0,
  "lastErrorCode" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  "completedAt" TIMESTAMPTZ(6),
  CONSTRAINT billing_upgrade_synthetic_operation_quote_fkey FOREIGN KEY ("quoteId", "organizationId")
    REFERENCES billing_upgrade_synthetic_quotes(id, "organizationId") ON DELETE RESTRICT,
  CONSTRAINT billing_upgrade_synthetic_operation_subscription_fkey FOREIGN KEY ("subscriptionId", "organizationId")
    REFERENCES organization_subscriptions(id, "organizationId") ON DELETE RESTRICT
);
CREATE UNIQUE INDEX billing_upgrade_synthetic_operation_quote_unique ON billing_upgrade_synthetic_operations("organizationId", "quoteId");
CREATE UNIQUE INDEX billing_upgrade_synthetic_operation_idempotency_unique ON billing_upgrade_synthetic_operations("organizationId", "idempotencyKey");
CREATE INDEX billing_upgrade_synthetic_operation_recovery_idx ON billing_upgrade_synthetic_operations(status, "leaseExpiresAt", "createdAt");

CREATE TABLE billing_upgrade_synthetic_credit_reservations (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "sourcePaymentTransactionId" TEXT NOT NULL,
  "amountMinor" INTEGER NOT NULL CHECK ("amountMinor" > 0),
  currency TEXT NOT NULL CHECK (currency = 'INR'),
  status TEXT NOT NULL CHECK (status IN ('RESERVED','CONSUMED','RELEASED')),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  "consumedAt" TIMESTAMPTZ(6),
  "releasedAt" TIMESTAMPTZ(6),
  CONSTRAINT billing_upgrade_synthetic_credit_operation_unique UNIQUE ("operationId"),
  CONSTRAINT billing_upgrade_synthetic_credit_quote_fkey FOREIGN KEY ("quoteId", "organizationId")
    REFERENCES billing_upgrade_synthetic_quotes(id, "organizationId") ON DELETE RESTRICT,
  CONSTRAINT billing_upgrade_synthetic_credit_operation_fkey FOREIGN KEY ("operationId")
    REFERENCES billing_upgrade_synthetic_operations(id) ON DELETE RESTRICT,
  CONSTRAINT billing_upgrade_synthetic_credit_source_fkey FOREIGN KEY ("sourcePaymentTransactionId", "organizationId")
    REFERENCES payment_transactions(id, "organizationId") ON DELETE RESTRICT,
  CONSTRAINT billing_upgrade_synthetic_credit_status_check CHECK (
    (status = 'RESERVED' AND "consumedAt" IS NULL AND "releasedAt" IS NULL) OR
    (status = 'CONSUMED' AND "consumedAt" IS NOT NULL AND "releasedAt" IS NULL) OR
    (status = 'RELEASED' AND "releasedAt" IS NOT NULL AND "consumedAt" IS NULL)
  )
);
CREATE UNIQUE INDEX billing_upgrade_synthetic_credit_source_single_use_idx
  ON billing_upgrade_synthetic_credit_reservations("sourcePaymentTransactionId") WHERE status IN ('RESERVED','CONSUMED');

CREATE TABLE billing_upgrade_synthetic_provider_steps (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  step TEXT NOT NULL CHECK (step IN ('REPLACEMENT_CREATE','MANDATE_AUTHORIZATION','COLLECTION','SOURCE_CANCELLATION')),
  "idempotencyKey" TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('INTENT','CONFIRMED','AMBIGUOUS','FAILED')),
  request JSONB NOT NULL,
  response JSONB,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  "confirmedAt" TIMESTAMPTZ(6),
  CONSTRAINT billing_upgrade_synthetic_step_operation_fkey FOREIGN KEY ("operationId")
    REFERENCES billing_upgrade_synthetic_operations(id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX billing_upgrade_synthetic_step_once_idx ON billing_upgrade_synthetic_provider_steps("operationId",step);
CREATE UNIQUE INDEX billing_upgrade_synthetic_step_idempotency_idx ON billing_upgrade_synthetic_provider_steps("organizationId","idempotencyKey");

CREATE TABLE billing_upgrade_synthetic_payments (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL,
  "amountMinor" INTEGER NOT NULL CHECK ("amountMinor" > 0),
  currency TEXT NOT NULL CHECK (currency = 'INR'),
  status TEXT NOT NULL CHECK (status IN ('CAPTURED','REFUNDED','DISPUTED')),
  "capturedAt" TIMESTAMPTZ(6) NOT NULL,
  "providerPaymentId" TEXT NOT NULL,
  "syntheticOnly" BOOLEAN NOT NULL CHECK ("syntheticOnly" = TRUE),
  CONSTRAINT billing_upgrade_synthetic_payment_operation_unique UNIQUE ("operationId"),
  CONSTRAINT billing_upgrade_synthetic_payment_operation_fkey FOREIGN KEY ("operationId")
    REFERENCES billing_upgrade_synthetic_operations(id) ON DELETE RESTRICT,
  CONSTRAINT billing_upgrade_synthetic_payment_quote_fkey FOREIGN KEY ("quoteId", "organizationId")
    REFERENCES billing_upgrade_synthetic_quotes(id, "organizationId") ON DELETE RESTRICT
);

CREATE TABLE billing_upgrade_synthetic_invoice_outbox (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING','PROCESSING','COMPLETED','FAILED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  "lastErrorCode" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  "completedAt" TIMESTAMPTZ(6),
  CONSTRAINT billing_upgrade_synthetic_invoice_operation_unique UNIQUE ("operationId"),
  CONSTRAINT billing_upgrade_synthetic_invoice_id_unique UNIQUE ("invoiceId"),
  CONSTRAINT billing_upgrade_synthetic_invoice_idempotency_unique UNIQUE ("idempotencyKey"),
  CONSTRAINT billing_upgrade_synthetic_invoice_operation_fkey FOREIGN KEY ("operationId")
    REFERENCES billing_upgrade_synthetic_operations(id) ON DELETE RESTRICT
);
CREATE INDEX billing_upgrade_synthetic_invoice_retry_idx ON billing_upgrade_synthetic_invoice_outbox(status,"nextAttemptAt");

CREATE TABLE billing_upgrade_synthetic_invoice_ledger (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL UNIQUE,
  "paymentId" TEXT,
  "amountMinor" INTEGER NOT NULL CHECK ("amountMinor" >= 0),
  currency TEXT NOT NULL CHECK (currency = 'INR'),
  "documentHash" TEXT NOT NULL,
  "issuedAt" TIMESTAMPTZ(6) NOT NULL,
  "syntheticOnly" BOOLEAN NOT NULL CHECK ("syntheticOnly" = TRUE),
  "snapshot" JSONB NOT NULL,
  CONSTRAINT billing_upgrade_synthetic_invoice_operation_fkey FOREIGN KEY ("operationId")
    REFERENCES billing_upgrade_synthetic_operations(id) ON DELETE RESTRICT
);

CREATE FUNCTION billing_upgrade_synthetic_reject_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'synthetic financial evidence is immutable';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER billing_upgrade_synthetic_consent_immutable_trigger
  BEFORE UPDATE OR DELETE ON billing_upgrade_synthetic_consents FOR EACH ROW EXECUTE FUNCTION billing_upgrade_synthetic_reject_mutation();
CREATE TRIGGER billing_upgrade_synthetic_payment_immutable_trigger
  BEFORE UPDATE OR DELETE ON billing_upgrade_synthetic_payments FOR EACH ROW EXECUTE FUNCTION billing_upgrade_synthetic_reject_mutation();
CREATE TRIGGER billing_upgrade_synthetic_invoice_immutable_trigger
  BEFORE UPDATE OR DELETE ON billing_upgrade_synthetic_invoice_ledger FOR EACH ROW EXECUTE FUNCTION billing_upgrade_synthetic_reject_mutation();

CREATE FUNCTION billing_upgrade_synthetic_history_immutable() RETURNS trigger AS $$
BEGIN
  IF OLD.source='SYNTHETIC_UPGRADE' THEN RAISE EXCEPTION 'synthetic subscription history is immutable'; END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER billing_upgrade_synthetic_history_immutable_trigger
  BEFORE UPDATE OR DELETE ON subscription_history FOR EACH ROW EXECUTE FUNCTION billing_upgrade_synthetic_history_immutable();

COMMIT;
