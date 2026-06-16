-- Phase B: max bid rounds, BAFO flag, commercial comparison mode

ALTER TABLE "rfqs" ADD COLUMN IF NOT EXISTS "maxBidRounds" INTEGER;
ALTER TABLE "rfqs" ADD COLUMN IF NOT EXISTS "commercialComparisonMode" TEXT NOT NULL DEFAULT 'GRAND_TOTAL';

ALTER TABLE "bid_rounds" ADD COLUMN IF NOT EXISTS "isBafoRound" BOOLEAN NOT NULL DEFAULT false;
