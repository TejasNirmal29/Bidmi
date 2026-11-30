-- Migration: 20261122000000_scheduled_downgrade_fencing_lease
-- Adds durable lease token, lease expiry, and fencing generation to subscription_plan_change_requests
-- to replace time-based heuristics with durable multi-instance concurrency control.

ALTER TABLE "subscription_plan_change_requests"
    ADD COLUMN IF NOT EXISTS "leaseToken" TEXT,
    ADD COLUMN IF NOT EXISTS "leaseExpiresAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "fencingGeneration" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "subscription_plan_change_requests_downgrade_lease_idx"
    ON "subscription_plan_change_requests"("status", "leaseExpiresAt");
