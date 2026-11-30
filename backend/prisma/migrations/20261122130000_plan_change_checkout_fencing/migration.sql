-- Add a monotonic fencing generation for synchronous checkout confirmations.
-- Existing rows start at generation zero; every newly acquired confirmation
-- or recovery lease increments this value before any external provider action.
ALTER TABLE "plan_change_payment_operations"
    ADD COLUMN IF NOT EXISTS "fencingGeneration" INTEGER NOT NULL DEFAULT 0;
