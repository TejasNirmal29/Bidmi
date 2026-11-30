-- Migration: 20261121120000_plan_change_operation_hardening
-- Adds uniqueness on paymentId, adds status check for CANCELED/WITHDRAWN,
-- and adds durable background worker lease and retry columns.

-- 1. Unique constraint on paymentId (prevent duplicate payment consumption across operations)
DROP INDEX IF EXISTS "plan_change_payment_operations_payment_idx";
DROP INDEX IF EXISTS "plan_change_payment_operations_payment_unique";

CREATE UNIQUE INDEX "plan_change_payment_operations_payment_unique"
    ON "plan_change_payment_operations"("paymentId") WHERE "paymentId" IS NOT NULL;

-- 2. Update status check constraint to include CANCELED and WITHDRAWN
ALTER TABLE "plan_change_payment_operations"
    DROP CONSTRAINT IF EXISTS "plan_change_payment_operations_status_check";

ALTER TABLE "plan_change_payment_operations"
    ADD CONSTRAINT "plan_change_payment_operations_status_check"
    CHECK ("status" IN (
        'AUTHORIZATION_PENDING',
        'PAYMENT_VERIFIED',
        'PROVIDER_UPDATE_PENDING',
        'PROVIDER_CONFIRMED',
        'ENTITLEMENT_ACTIVATED',
        'COMPLETED',
        'FAILED',
        'RECONCILIATION_REQUIRED',
        'EXPIRED',
        'CANCELED',
        'WITHDRAWN'
    ));

-- 3. Add durable reconciliation worker lease and retry columns
ALTER TABLE "plan_change_payment_operations"
    ADD COLUMN IF NOT EXISTS "attemptCount" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "lastAttemptAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "nextAttemptAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "leaseToken" TEXT,
    ADD COLUMN IF NOT EXISTS "leaseExpiresAt" TIMESTAMP(3);

-- 4. Index for durable reconciliation worker claiming
CREATE INDEX IF NOT EXISTS "plan_change_payment_operations_reconcile_idx"
    ON "plan_change_payment_operations"("status", "nextAttemptAt", "leaseExpiresAt");
