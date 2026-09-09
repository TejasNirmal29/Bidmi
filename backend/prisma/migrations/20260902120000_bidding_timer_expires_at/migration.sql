-- Persist bidding timer expiry so the cron job can filter in SQL and
-- not starve later/shorter timers by only scanning the 50 oldest ACTIVE rows.
ALTER TABLE "bidding_timers" ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3);

UPDATE "bidding_timers" AS bt
SET "expiresAt" = LEAST(
  CASE bt."durationUnit"::text
    WHEN 'MINUTES' THEN bt."startedAt" + (bt."durationValue" * INTERVAL '1 minute')
    WHEN 'HOURS' THEN bt."startedAt" + (bt."durationValue" * INTERVAL '1 hour')
    ELSE bt."startedAt" + (bt."durationValue" * INTERVAL '1 day')
  END,
  COALESCE(r."submissionDeadline",
    CASE bt."durationUnit"::text
      WHEN 'MINUTES' THEN bt."startedAt" + (bt."durationValue" * INTERVAL '1 minute')
      WHEN 'HOURS' THEN bt."startedAt" + (bt."durationValue" * INTERVAL '1 hour')
      ELSE bt."startedAt" + (bt."durationValue" * INTERVAL '1 day')
    END)
)
FROM "rfqs" AS r
WHERE r.id = bt."rfqId"
  AND bt."expiresAt" IS NULL
  AND bt.status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS "bidding_timers_status_expiresAt_idx"
  ON "bidding_timers"("status", "expiresAt");
