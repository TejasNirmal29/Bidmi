-- Plan price IDs are TEXT identifiers in BidMI. Keep the pending target FK
-- column in the same type so joins and scheduled entitlement application work.
ALTER TABLE organization_subscriptions
  ALTER COLUMN "scheduledPlanPriceId" TYPE TEXT
  USING "scheduledPlanPriceId"::text;
