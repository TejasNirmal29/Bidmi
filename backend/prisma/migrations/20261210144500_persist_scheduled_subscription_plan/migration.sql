ALTER TABLE organization_subscriptions
  ADD COLUMN "scheduledPlanPriceId" UUID,
  ADD COLUMN "scheduledPlanEffectiveAt" TIMESTAMPTZ(3);

CREATE INDEX "organization_subscriptions_scheduled_plan_idx"
  ON organization_subscriptions ("scheduledPlanEffectiveAt")
  WHERE "scheduledPlanPriceId" IS NOT NULL;
