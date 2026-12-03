ALTER TABLE "organization_subscriptions" ADD COLUMN IF NOT EXISTS "trialWelcomeAcknowledgedAt" TIMESTAMPTZ(3);
