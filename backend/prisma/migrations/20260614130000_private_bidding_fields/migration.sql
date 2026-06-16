-- Private bidding: RFQ type and vendor selection mode

CREATE TYPE "RfqType" AS ENUM ('PUBLIC', 'PRIVATE');
CREATE TYPE "VendorSelectionMode" AS ENUM ('OPEN', 'SPECIFIC', 'CATEGORY', 'SEALED');

ALTER TABLE "rfqs" ADD COLUMN IF NOT EXISTS "rfqType" "RfqType" NOT NULL DEFAULT 'PRIVATE';
ALTER TABLE "rfqs" ADD COLUMN IF NOT EXISTS "vendorSelectionMode" "VendorSelectionMode" NOT NULL DEFAULT 'SPECIFIC';

CREATE INDEX IF NOT EXISTS "rfqs_rfqType_idx" ON "rfqs"("rfqType");
CREATE INDEX IF NOT EXISTS "rfqs_vendorSelectionMode_idx" ON "rfqs"("vendorSelectionMode");
