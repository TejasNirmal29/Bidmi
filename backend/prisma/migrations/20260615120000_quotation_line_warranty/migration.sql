-- AlterTable
ALTER TABLE "quotations" ADD COLUMN "quoteValidUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "quotation_lines" ADD COLUMN "warrantyMonths" INTEGER,
ADD COLUMN "brandOffered" TEXT;

ALTER TABLE "quotation_lines" DROP COLUMN IF EXISTS "deliveryDays";

-- AlterTable
ALTER TABLE "purchase_order_lines" ADD COLUMN "warrantyMonths" INTEGER;
