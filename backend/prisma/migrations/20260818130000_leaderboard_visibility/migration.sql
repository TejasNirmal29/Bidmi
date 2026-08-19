-- Vendor leaderboard visibility toggles (when leaderboard is active).
ALTER TABLE "rfqs" ADD COLUMN "leaderboardShowRank" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "rfqs" ADD COLUMN "leaderboardShowNames" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "rfqs" ADD COLUMN "leaderboardShowPrices" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "rfqs" ADD COLUMN "leaderboardOwnRankOnly" BOOLEAN NOT NULL DEFAULT false;
