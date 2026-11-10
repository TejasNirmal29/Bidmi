ALTER TABLE "organization_subscriptions"
ADD COLUMN "providerStatus" TEXT,
ADD COLUMN "providerStatusEventAt" TIMESTAMPTZ;

ALTER TABLE "payment_transactions"
ADD COLUMN "providerCreatedAt" TIMESTAMPTZ;
