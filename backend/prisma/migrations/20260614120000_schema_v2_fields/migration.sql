-- Schema v2: quotation line quantity, RFQ negotiation rounds, platform config fields

-- QuotationLine.quantity (required for submitted bid quantities)
ALTER TABLE "quotation_lines" ADD COLUMN IF NOT EXISTS "quantity" DECIMAL(12,3) NOT NULL DEFAULT 1;

UPDATE "quotation_lines" ql
SET "quantity" = rli."quantity"
FROM "rfq_line_items" rli
WHERE ql."rfqLineItemId" = rli."id"
  AND ql."quantity" = 1;

-- Rfq.negotiationMaxRounds
ALTER TABLE "rfqs" ADD COLUMN IF NOT EXISTS "negotiationMaxRounds" INTEGER;

-- PlatformConfig quotation prefix and default negotiation cap
ALTER TABLE "platform_config" ADD COLUMN IF NOT EXISTS "quotationCodePrefix" TEXT NOT NULL DEFAULT 'QUO';
ALTER TABLE "platform_config" ADD COLUMN IF NOT EXISTS "defaultNegotiationMaxRounds" INTEGER NOT NULL DEFAULT 3;

-- Negotiation status index (vendor dashboard / evaluation filters)
CREATE INDEX IF NOT EXISTS "negotiations_status_idx" ON "negotiations"("status");
