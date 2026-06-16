-- DropIndex
DROP INDEX "rfqs_rfqType_idx";

-- DropIndex
DROP INDEX "rfqs_vendorSelectionMode_idx";

-- AlterTable
ALTER TABLE "quotation_lines" ALTER COLUMN "quantity" DROP DEFAULT;

-- CreateIndex
CREATE INDEX "bidding_timers_status_startedAt_idx" ON "bidding_timers"("status", "startedAt");
