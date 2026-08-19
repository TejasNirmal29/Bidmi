-- Track which bid round supplied the vendor's best (lowest) quote for reverse-auction ranking.
ALTER TABLE "bid_rankings" ADD COLUMN "sourceBidRound" INTEGER;
