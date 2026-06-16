-- Vendor evaluation, scoring, and ranking enhancement (idempotent)

DO $$
BEGIN
  CREATE TYPE "VendorEvaluationStatus" AS ENUM (
    'UNDER_EVALUATION',
    'QUALIFIED',
    'RANKED',
    'AWARD_RECOMMENDED',
    'AWARDED',
    'REJECTED',
    'DISQUALIFIED',
    'NOT_SELECTED'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "rfqs" ADD COLUMN IF NOT EXISTS "evaluationCompletedAt" TIMESTAMP(3);
ALTER TABLE "rfqs" ADD COLUMN IF NOT EXISTS "rankingsApprovedAt" TIMESTAMP(3);
ALTER TABLE "rfqs" ADD COLUMN IF NOT EXISTS "rankingsApprovedById" TEXT;
ALTER TABLE "rfqs" ADD COLUMN IF NOT EXISTS "rankingsPublishedAt" TIMESTAMP(3);
ALTER TABLE "rfqs" ADD COLUMN IF NOT EXISTS "technicalScoreWeight" INTEGER NOT NULL DEFAULT 40;
ALTER TABLE "rfqs" ADD COLUMN IF NOT EXISTS "commercialScoreWeight" INTEGER NOT NULL DEFAULT 60;

ALTER TABLE "bid_rankings" ADD COLUMN IF NOT EXISTS "rankPosition" INTEGER;
ALTER TABLE "bid_rankings" ADD COLUMN IF NOT EXISTS "technicalScore" DECIMAL(5,2);
ALTER TABLE "bid_rankings" ADD COLUMN IF NOT EXISTS "commercialScore" DECIMAL(5,2);
ALTER TABLE "bid_rankings" ADD COLUMN IF NOT EXISTS "totalScore" DECIMAL(5,2);
ALTER TABLE "bid_rankings" ADD COLUMN IF NOT EXISTS "buyerRemarks" TEXT;
ALTER TABLE "bid_rankings" ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT;
ALTER TABLE "bid_rankings" ADD COLUMN IF NOT EXISTS "disqualifyReason" TEXT;
ALTER TABLE "bid_rankings" ADD COLUMN IF NOT EXISTS "overrideReason" TEXT;
ALTER TABLE "bid_rankings" ADD COLUMN IF NOT EXISTS "isOverridden" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "bid_rankings" ADD COLUMN IF NOT EXISTS "evaluatedAt" TIMESTAMP(3);
ALTER TABLE "bid_rankings" ADD COLUMN IF NOT EXISTS "evaluatedByUserId" TEXT;
ALTER TABLE "bid_rankings" ADD COLUMN IF NOT EXISTS "publishedAt" TIMESTAMP(3);

-- status column: add only if missing (enum type must exist first)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'bid_rankings' AND column_name = 'status'
  ) THEN
    ALTER TABLE "bid_rankings"
    ADD COLUMN "status" "VendorEvaluationStatus" NOT NULL DEFAULT 'UNDER_EVALUATION';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'rfqs_rankingsApprovedById_fkey'
  ) THEN
    ALTER TABLE "rfqs"
    ADD CONSTRAINT "rfqs_rankingsApprovedById_fkey"
    FOREIGN KEY ("rankingsApprovedById") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bid_rankings_evaluatedByUserId_fkey'
  ) THEN
    ALTER TABLE "bid_rankings"
    ADD CONSTRAINT "bid_rankings_evaluatedByUserId_fkey"
    FOREIGN KEY ("evaluatedByUserId") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bid_rankings_vendorId_fkey'
  ) THEN
    ALTER TABLE "bid_rankings"
    ADD CONSTRAINT "bid_rankings_vendorId_fkey"
    FOREIGN KEY ("vendorId") REFERENCES "vendors"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "bid_rankings_rfqId_rankPosition_idx"
  ON "bid_rankings"("rfqId", "rankPosition");

CREATE INDEX IF NOT EXISTS "bid_rankings_vendorId_idx" ON "bid_rankings"("vendorId");
