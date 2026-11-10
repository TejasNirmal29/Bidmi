-- Provider period values are UTC instants. Preserve existing timestamp values
-- by interpreting their stored wall-clock representation as UTC; fresh rows
-- are stored as timestamptz and no longer depend on the host timezone.
ALTER TABLE "organization_subscriptions"
  ALTER COLUMN "currentPeriodStart" TYPE TIMESTAMPTZ(3)
    USING "currentPeriodStart" AT TIME ZONE 'UTC',
  ALTER COLUMN "currentPeriodEnd" TYPE TIMESTAMPTZ(3)
    USING "currentPeriodEnd" AT TIME ZONE 'UTC',
  ALTER COLUMN "trialEndsAt" TYPE TIMESTAMPTZ(3)
    USING "trialEndsAt" AT TIME ZONE 'UTC';
