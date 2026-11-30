-- Migration: 20261122120000_plan_change_capture_provenance_and_mutation_dispatch
-- Adds durable capture evidence provenance and external mutation dispatch intent tracking.

ALTER TABLE "plan_change_payment_operations"
    ADD COLUMN IF NOT EXISTS "captureProvenAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "captureEvidenceSource" TEXT,
    ADD COLUMN IF NOT EXISTS "mutationDispatchedAt" TIMESTAMP(3);

ALTER TABLE "subscription_plan_change_requests"
    ADD COLUMN IF NOT EXISTS "mutationDispatchedAt" TIMESTAMP(3);
