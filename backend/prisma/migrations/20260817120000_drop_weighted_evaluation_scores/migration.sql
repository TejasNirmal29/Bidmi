-- Rank by quoted commercial amount (L1 = lowest). Drop unused weighted scores.
ALTER TABLE "rfqs" DROP COLUMN IF EXISTS "technicalScoreWeight";
ALTER TABLE "rfqs" DROP COLUMN IF EXISTS "commercialScoreWeight";

ALTER TABLE "bid_rankings" DROP COLUMN IF EXISTS "technicalScore";
ALTER TABLE "bid_rankings" DROP COLUMN IF EXISTS "commercialScore";
ALTER TABLE "bid_rankings" DROP COLUMN IF EXISTS "totalScore";
