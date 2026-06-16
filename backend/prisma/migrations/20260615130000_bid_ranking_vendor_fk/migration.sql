-- Link bid_rankings.vendorId to vendors for Prisma relation + ranking vendor names
ALTER TABLE "bid_rankings"
ADD CONSTRAINT "bid_rankings_vendorId_fkey"
FOREIGN KEY ("vendorId") REFERENCES "vendors"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "bid_rankings_vendorId_idx" ON "bid_rankings"("vendorId");
