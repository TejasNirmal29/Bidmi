-- Bill-to and ship-to addresses on purchase orders (copied from RFQ / company at generate).
ALTER TABLE "purchase_orders"
  ADD COLUMN IF NOT EXISTS "billingCompanyName" TEXT,
  ADD COLUMN IF NOT EXISTS "billingContactName" TEXT,
  ADD COLUMN IF NOT EXISTS "billingPhone" TEXT,
  ADD COLUMN IF NOT EXISTS "billingAddress" TEXT,
  ADD COLUMN IF NOT EXISTS "billingCity" TEXT,
  ADD COLUMN IF NOT EXISTS "billingState" TEXT,
  ADD COLUMN IF NOT EXISTS "billingPincode" TEXT,
  ADD COLUMN IF NOT EXISTS "billingGstNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "shippingSameAsBilling" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "shippingCompanyName" TEXT,
  ADD COLUMN IF NOT EXISTS "shippingContactName" TEXT,
  ADD COLUMN IF NOT EXISTS "shippingPhone" TEXT,
  ADD COLUMN IF NOT EXISTS "shippingAddress" TEXT,
  ADD COLUMN IF NOT EXISTS "shippingCity" TEXT,
  ADD COLUMN IF NOT EXISTS "shippingState" TEXT,
  ADD COLUMN IF NOT EXISTS "shippingPincode" TEXT,
  ADD COLUMN IF NOT EXISTS "shippingGstNumber" TEXT;
