-- Razorpay created_at values are UTC instants. Store the durable inbox event
-- timestamp as timestamptz so PostgreSQL/node timezone settings cannot shift
-- event ordering by the host's local offset.
ALTER TABLE "billing_webhook_events"
  ALTER COLUMN "providerCreatedAt" TYPE TIMESTAMPTZ(6)
    USING "providerCreatedAt" AT TIME ZONE 'UTC';
