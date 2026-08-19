-- Buyer/vendor negotiations are optional on the RFQ. Default Active.
ALTER TABLE "rfqs" ADD COLUMN IF NOT EXISTS "allowNegotiations" BOOLEAN NOT NULL DEFAULT true;
