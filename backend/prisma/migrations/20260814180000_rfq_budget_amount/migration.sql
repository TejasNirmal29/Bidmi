-- Buyer-only RFQ budget used for savings analytics.
ALTER TABLE "rfqs"
  ADD COLUMN IF NOT EXISTS "budgetAmount" DECIMAL(15, 2);
