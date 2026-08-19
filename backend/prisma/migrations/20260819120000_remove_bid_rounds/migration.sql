-- Remove multi-round bidding: consolidate to one quote/ranking per vendor, then drop round artifacts.

-- Freight totals per quotation (for comparable amount)
CREATE TEMP TABLE _quote_freight AS
SELECT ql."quotationId", COALESCE(SUM(ql."freightAmount"), 0) AS freight_total
FROM "quotation_lines" ql
GROUP BY ql."quotationId";

-- Comparable commercial amount per quotation (matches application logic)
CREATE TEMP TABLE _quote_comparable AS
SELECT
  q."id",
  q."rfqId",
  q."vendorId",
  q."bidRoundNumber",
  q."submittedAt",
  q."updatedAt",
  q."status",
  CASE
    WHEN r."commercialComparisonMode" = 'EX_GST_EXCLUDING_FREIGHT' THEN ROUND(q."subtotalAmount")
    WHEN r."commercialComparisonMode" = 'LANDED_COST' THEN ROUND(q."subtotalAmount" + COALESCE(f.freight_total, 0))
    WHEN r."commercialComparisonMode" = 'INCL_GST_EXCLUDING_FREIGHT' THEN ROUND(q."grandTotal" - COALESCE(f.freight_total, 0))
    ELSE ROUND(q."grandTotal")
  END AS comparable_amount,
  CASE WHEN q."status" IN ('SUBMITTED', 'REVISED') THEN 1 ELSE 0 END AS is_submitted
FROM "quotations" q
JOIN "rfqs" r ON r."id" = q."rfqId"
LEFT JOIN _quote_freight f ON f."quotationId" = q."id";

-- Rank quotations per vendor: prefer submitted, then lowest amount, then latest round/submittedAt
CREATE TEMP TABLE _quotes_to_keep AS
SELECT "id"
FROM (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "rfqId", "vendorId"
      ORDER BY
        is_submitted DESC,
        comparable_amount ASC NULLS LAST,
        "bidRoundNumber" DESC,
        "submittedAt" DESC NULLS LAST,
        "updatedAt" DESC
    ) AS rn
  FROM _quote_comparable
) ranked
WHERE rn = 1;

-- Delete duplicate quotations (lines/documents cascade)
DELETE FROM "quotations" q
WHERE NOT EXISTS (SELECT 1 FROM _quotes_to_keep k WHERE k."id" = q."id");

-- Keep one ranking row per vendor (lowest rank position, then latest bid round)
CREATE TEMP TABLE _rankings_to_keep AS
SELECT "id"
FROM (
  SELECT
    br."id",
    ROW_NUMBER() OVER (
      PARTITION BY br."rfqId", br."vendorId"
      ORDER BY
        br."rankPosition" ASC NULLS LAST,
        br."bidRoundNumber" DESC,
        br."evaluatedAt" DESC NULLS LAST
    ) AS rn
  FROM "bid_rankings" br
) ranked
WHERE rn = 1;

DELETE FROM "bid_rankings" br
WHERE NOT EXISTS (SELECT 1 FROM _rankings_to_keep k WHERE k."id" = br."id");

-- Drop round-scoped constraints and columns
DROP INDEX IF EXISTS "quotations_rfqId_vendorId_bidRoundNumber_key";
DROP INDEX IF EXISTS "quotations_rfqId_bidRoundNumber_idx";
DROP INDEX IF EXISTS "bid_rankings_rfqId_vendorId_bidRoundNumber_key";
DROP INDEX IF EXISTS "bid_rankings_rfqId_bidRoundNumber_idx";

ALTER TABLE "quotations" DROP COLUMN IF EXISTS "bidRoundNumber";
ALTER TABLE "bid_rankings" DROP COLUMN IF EXISTS "bidRoundNumber";
ALTER TABLE "bid_rankings" DROP COLUMN IF EXISTS "sourceBidRound";

CREATE UNIQUE INDEX IF NOT EXISTS "quotations_rfqId_vendorId_key" ON "quotations"("rfqId", "vendorId");
CREATE UNIQUE INDEX IF NOT EXISTS "bid_rankings_rfqId_vendorId_key" ON "bid_rankings"("rfqId", "vendorId");

ALTER TABLE "rfqs" DROP COLUMN IF EXISTS "currentBidRound";
ALTER TABLE "rfqs" DROP COLUMN IF EXISTS "maxBidRounds";

DROP TABLE IF EXISTS "bid_rounds";
DROP TYPE IF EXISTS "BidRoundStatus";
