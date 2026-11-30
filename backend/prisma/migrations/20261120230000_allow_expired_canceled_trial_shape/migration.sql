-- Forward migration: alter organization_subscriptions_trial_paid_shape_check to permit EXPIRED and CANCELED trial statuses
-- Preserves immutability of historical migration 20261111090000_independent_trial_catalog

ALTER TABLE "organization_subscriptions" DROP CONSTRAINT IF EXISTS "organization_subscriptions_trial_paid_shape_check";

ALTER TABLE "organization_subscriptions" ADD CONSTRAINT "organization_subscriptions_trial_paid_shape_check"
  CHECK (
    ("planPriceId" IS NOT NULL AND "trialCatalogEntryId" IS NULL)
    OR
    (
      "planPriceId" IS NULL
      AND "trialCatalogEntryId" IS NOT NULL
      AND "status" IN ('TRIALING', 'EXPIRED', 'CANCELED')
      AND "razorpaySubscriptionId" IS NULL
      AND "providerStatus" IS NULL
      AND NOT "cancelAtPeriodEnd"
      AND "currentPeriodStart" IS NOT NULL
      AND "currentPeriodEnd" IS NOT NULL
      AND "trialEndsAt" = "currentPeriodEnd"
      AND "trialEndsAt" > "currentPeriodStart"
      AND "trialEndsAt" <= "currentPeriodStart" + INTERVAL '30 days'
    )
  );
