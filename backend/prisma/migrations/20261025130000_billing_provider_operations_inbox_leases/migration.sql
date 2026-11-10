-- Durable Billing Phase 2B primitives. Additive only; no provider calls or
-- entitlement mutations are performed by this migration.

CREATE TYPE "BillingProviderOperationType" AS ENUM (
  'CUSTOMER_CREATE', 'SUBSCRIPTION_CREATE', 'SUBSCRIPTION_CANCEL'
);
CREATE TYPE "BillingProviderOperationState" AS ENUM (
  'PENDING', 'SUBMITTED', 'SUCCEEDED', 'AMBIGUOUS', 'FAILED', 'RECONCILIATION_REQUIRED'
);
CREATE TYPE "BillingProviderMode" AS ENUM ('DISABLED', 'RAZORPAY_TEST', 'RAZORPAY_LIVE');
ALTER TYPE "BillingWebhookStatus" ADD VALUE 'QUARANTINED';

ALTER TABLE "billing_webhook_events"
  ADD COLUMN "diagnosticsCode" TEXT,
  ADD COLUMN "leaseToken" TEXT,
  ADD COLUMN "leaseExpiresAt" TIMESTAMP(3),
  ADD COLUMN "nextAttemptAt" TIMESTAMP(3),
  ADD COLUMN "lastAttemptAt" TIMESTAMP(3),
  ADD COLUMN "providerCreatedAt" TIMESTAMP(3);

CREATE INDEX "billing_webhook_events_retry_idx"
  ON "billing_webhook_events"("status", "nextAttemptAt", "leaseExpiresAt", "receivedAt");

CREATE TABLE "billing_provider_operations" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "operationType" "BillingProviderOperationType" NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "providerMode" "BillingProviderMode" NOT NULL,
  "providerObjectId" TEXT,
  "requestFingerprint" TEXT NOT NULL,
  "state" "BillingProviderOperationState" NOT NULL DEFAULT 'PENDING',
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "lastAttemptAt" TIMESTAMP(3),
  "nextAttemptAt" TIMESTAMP(3),
  "lastErrorCategory" TEXT,
  "reconciliationStatus" TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
  "reconciliationNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "billing_provider_operations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_provider_operations_organizationId_fkey" FOREIGN KEY ("organizationId")
    REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "billing_provider_operations_attempt_count_check" CHECK ("attemptCount" >= 0),
  CONSTRAINT "billing_provider_operations_fingerprint_check" CHECK (length("requestFingerprint") BETWEEN 1 AND 128),
  CONSTRAINT "billing_provider_operations_reconciliation_status_check"
    CHECK ("reconciliationStatus" IN ('NOT_REQUIRED', 'PENDING', 'RECONCILED', 'OPERATOR_REQUIRED', 'FAILED'))
);

CREATE UNIQUE INDEX "billing_provider_operations_org_type_idempotency_key"
  ON "billing_provider_operations"("organizationId", "operationType", "idempotencyKey");
CREATE UNIQUE INDEX "billing_provider_operations_provider_object_key"
  ON "billing_provider_operations"("providerMode", "providerObjectId");
CREATE INDEX "billing_provider_operations_state_nextAttemptAt_updatedAt_idx"
  ON "billing_provider_operations"("state", "nextAttemptAt", "updatedAt");
CREATE INDEX "billing_provider_operations_reconciliationStatus_updatedAt_idx"
  ON "billing_provider_operations"("reconciliationStatus", "updatedAt");
