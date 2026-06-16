-- Enterprise vendor profile: branding, verification, addresses, contacts, capabilities

CREATE TYPE "VendorVerificationStatus" AS ENUM ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED');
CREATE TYPE "VendorDocumentStatus" AS ENUM ('UPLOADED', 'VERIFIED', 'EXPIRED', 'REJECTED');
CREATE TYPE "VendorAddressType" AS ENUM ('HEAD_OFFICE', 'BRANCH', 'WAREHOUSE', 'FACTORY');
CREATE TYPE "VendorContactRole" AS ENUM ('PRIMARY', 'SALES', 'FINANCE', 'OPERATIONS', 'PROCUREMENT');

ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "logoUrl" TEXT;
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "bannerUrl" TEXT;
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "verificationStatus" "VendorVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED';
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "verifiedAt" TIMESTAMP(3);
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "businessType" TEXT;
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "cinNumber" TEXT;
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "msmeNumber" TEXT;
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "taxRegistrationDetails" TEXT;
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "otherRegistrations" TEXT;
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "country" TEXT DEFAULT 'IN';
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "corporateEmail" TEXT;
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "bankAccountHolder" TEXT;
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "bankBranchName" TEXT;
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "bankSwiftCode" TEXT;
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "productCategories" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "servicesOffered" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "brands" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "manufacturingCapabilities" TEXT;
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "deliveryRegions" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "vendor_documents" ADD COLUMN IF NOT EXISTS "status" "VendorDocumentStatus" NOT NULL DEFAULT 'UPLOADED';
ALTER TABLE "vendor_documents" ADD COLUMN IF NOT EXISTS "verifiedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "vendor_addresses" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "type" "VendorAddressType" NOT NULL DEFAULT 'HEAD_OFFICE',
    "country" TEXT NOT NULL DEFAULT 'IN',
    "state" TEXT,
    "city" TEXT,
    "pincode" TEXT,
    "addressLine1" TEXT NOT NULL,
    "addressLine2" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vendor_addresses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "vendor_contacts" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "role" "VendorContactRole" NOT NULL DEFAULT 'PRIMARY',
    "name" TEXT NOT NULL,
    "designation" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vendor_contacts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "vendor_addresses_vendorId_idx" ON "vendor_addresses"("vendorId");
CREATE INDEX IF NOT EXISTS "vendor_contacts_vendorId_idx" ON "vendor_contacts"("vendorId");

ALTER TABLE "vendor_addresses" DROP CONSTRAINT IF EXISTS "vendor_addresses_vendorId_fkey";
ALTER TABLE "vendor_addresses" ADD CONSTRAINT "vendor_addresses_vendorId_fkey"
  FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "vendor_contacts" DROP CONSTRAINT IF EXISTS "vendor_contacts_vendorId_fkey";
ALTER TABLE "vendor_contacts" ADD CONSTRAINT "vendor_contacts_vendorId_fkey"
  FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed head office from legacy flat address fields
INSERT INTO "vendor_addresses" ("id", "vendorId", "type", "country", "state", "city", "pincode", "addressLine1", "addressLine2", "isPrimary", "createdAt", "updatedAt")
SELECT
  'va_' || v."id",
  v."id",
  'HEAD_OFFICE'::"VendorAddressType",
  COALESCE(v."country", 'IN'),
  v."state",
  v."city",
  v."pincode",
  COALESCE(v."addressLine1", 'Address pending'),
  v."addressLine2",
  true,
  NOW(),
  NOW()
FROM "vendors" v
WHERE v."addressLine1" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "vendor_addresses" a WHERE a."vendorId" = v."id");

INSERT INTO "vendor_contacts" ("id", "vendorId", "role", "name", "email", "phone", "isPrimary", "createdAt", "updatedAt")
SELECT
  'vc_' || v."id",
  v."id",
  'PRIMARY'::"VendorContactRole",
  COALESCE(v."primaryContactName", v."tradingName"),
  v."primaryEmail",
  v."primaryPhone",
  true,
  NOW(),
  NOW()
FROM "vendors" v
WHERE NOT EXISTS (SELECT 1 FROM "vendor_contacts" c WHERE c."vendorId" = v."id" AND c."role" = 'PRIMARY');
