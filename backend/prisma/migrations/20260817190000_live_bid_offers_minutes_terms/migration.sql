-- Live bid: minutes on the countdown, buyer offered amount, RFQ terms HTML.

ALTER TYPE "TimerUnit" ADD VALUE IF NOT EXISTS 'MINUTES';

ALTER TABLE "price_revisions"
  ADD COLUMN IF NOT EXISTS "offeredAmount" DECIMAL(15, 2);

ALTER TABLE "rfqs"
  ADD COLUMN IF NOT EXISTS "termsAndConditions" TEXT;
