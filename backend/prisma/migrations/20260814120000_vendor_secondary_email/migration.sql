-- Optional secondary contact email for vendors (unique when set).
ALTER TABLE "vendors" ADD COLUMN "secondaryEmail" TEXT;

CREATE UNIQUE INDEX "vendors_secondaryEmail_key" ON "vendors"("secondaryEmail");
