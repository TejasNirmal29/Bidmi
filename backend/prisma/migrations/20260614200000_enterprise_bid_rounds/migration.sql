-- Enterprise workflow: extended RFQ statuses, bid rounds, round-scoped quotations/rankings

CREATE TYPE "BidRoundStatus" AS ENUM ('OPEN', 'SUBMISSION_CLOSED', 'EVALUATION', 'COMPLETED', 'ARCHIVED');

ALTER TYPE "RfqStatus" ADD VALUE IF NOT EXISTS 'CLARIFICATION';
ALTER TYPE "RfqStatus" ADD VALUE IF NOT EXISTS 'NEGOTIATION';
ALTER TYPE "RfqStatus" ADD VALUE IF NOT EXISTS 'FINAL_EVALUATION';
ALTER TYPE "RfqStatus" ADD VALUE IF NOT EXISTS 'AWARD_RECOMMENDATION';
ALTER TYPE "RfqStatus" ADD VALUE IF NOT EXISTS 'CONTRACTING';
ALTER TYPE "RfqStatus" ADD VALUE IF NOT EXISTS 'COMPLETED';
ALTER TYPE "RfqStatus" ADD VALUE IF NOT EXISTS 'RE_EVALUATION';

ALTER TABLE "rfqs" ADD COLUMN IF NOT EXISTS "currentBidRound" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS "bid_rounds" (
    "id" TEXT NOT NULL,
    "rfqId" TEXT NOT NULL,
    "roundNumber" INTEGER NOT NULL,
    "status" "BidRoundStatus" NOT NULL DEFAULT 'OPEN',
    "submissionDeadline" TIMESTAMP(3),
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "evaluationCompletedAt" TIMESTAMP(3),
    "awardedVendorId" TEXT,
    "awardedAt" TIMESTAMP(3),
    "reopenReason" TEXT,
    "reopenedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "bid_rounds_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "bid_rounds_rfqId_roundNumber_key" ON "bid_rounds"("rfqId", "roundNumber");
CREATE INDEX IF NOT EXISTS "bid_rounds_rfqId_idx" ON "bid_rounds"("rfqId");

ALTER TABLE "bid_rounds" DROP CONSTRAINT IF EXISTS "bid_rounds_rfqId_fkey";
ALTER TABLE "bid_rounds" ADD CONSTRAINT "bid_rounds_rfqId_fkey"
  FOREIGN KEY ("rfqId") REFERENCES "rfqs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "quotations" ADD COLUMN IF NOT EXISTS "bidRoundNumber" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "bid_rankings" ADD COLUMN IF NOT EXISTS "bidRoundNumber" INTEGER NOT NULL DEFAULT 1;

DROP INDEX IF EXISTS "quotations_rfqId_vendorId_key";
CREATE UNIQUE INDEX IF NOT EXISTS "quotations_rfqId_vendorId_bidRoundNumber_key"
  ON "quotations"("rfqId", "vendorId", "bidRoundNumber");
CREATE INDEX IF NOT EXISTS "quotations_rfqId_bidRoundNumber_idx"
  ON "quotations"("rfqId", "bidRoundNumber");

DROP INDEX IF EXISTS "bid_rankings_rfqId_vendorId_key";
CREATE UNIQUE INDEX IF NOT EXISTS "bid_rankings_rfqId_vendorId_bidRoundNumber_key"
  ON "bid_rankings"("rfqId", "vendorId", "bidRoundNumber");
CREATE INDEX IF NOT EXISTS "bid_rankings_rfqId_bidRoundNumber_idx"
  ON "bid_rankings"("rfqId", "bidRoundNumber");

-- Seed round 1 for existing RFQs
INSERT INTO "bid_rounds" ("id", "rfqId", "roundNumber", "status", "openedAt", "createdAt", "updatedAt")
SELECT
  'br_' || r."id",
  r."id",
  1,
  CASE
    WHEN r."status" IN ('AWARDED', 'COMPLETED', 'CANCELLED') THEN 'COMPLETED'::"BidRoundStatus"
    WHEN r."status" IN ('EVALUATION', 'NEGOTIATION', 'FINAL_EVALUATION', 'AWARD_RECOMMENDATION', 'RE_EVALUATION') THEN 'EVALUATION'::"BidRoundStatus"
    WHEN r."status" = 'CLOSED' THEN 'SUBMISSION_CLOSED'::"BidRoundStatus"
    ELSE 'OPEN'::"BidRoundStatus"
  END,
  COALESCE(r."publishedAt", r."createdAt"),
  NOW(),
  NOW()
FROM "rfqs" r
WHERE NOT EXISTS (
  SELECT 1 FROM "bid_rounds" b WHERE b."rfqId" = r."id" AND b."roundNumber" = 1
);
