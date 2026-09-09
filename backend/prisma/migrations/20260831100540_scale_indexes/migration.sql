-- DropForeignKey
ALTER TABLE "purchase_orders" DROP CONSTRAINT "purchase_orders_parentPoId_fkey";

-- DropForeignKey
ALTER TABLE "purchase_orders" DROP CONSTRAINT "purchase_orders_rfqId_fkey";

-- DropIndex
DROP INDEX "notifications_user_created_idx";

-- DropIndex
DROP INDEX "notifications_user_unread_created_idx";

-- DropIndex
DROP INDEX "price_revisions_status_respondBy_idx";

-- AlterTable
ALTER TABLE "vendor_addresses" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "vendor_contacts" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "vendors" ALTER COLUMN "productCategories" DROP DEFAULT,
ALTER COLUMN "servicesOffered" DROP DEFAULT,
ALTER COLUMN "brands" DROP DEFAULT,
ALTER COLUMN "deliveryRegions" DROP DEFAULT;

-- CreateIndex
CREATE INDEX "negotiations_organizationId_updatedAt_idx" ON "negotiations"("organizationId", "updatedAt");

-- CreateIndex
CREATE INDEX "notifications_userId_createdAt_idx" ON "notifications"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "notifications_userId_isRead_createdAt_idx" ON "notifications"("userId", "isRead", "createdAt");

-- CreateIndex
CREATE INDEX "quotations_organizationId_vendorId_updatedAt_idx" ON "quotations"("organizationId", "vendorId", "updatedAt");

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "rfqs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_parentPoId_fkey" FOREIGN KEY ("parentPoId") REFERENCES "purchase_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
