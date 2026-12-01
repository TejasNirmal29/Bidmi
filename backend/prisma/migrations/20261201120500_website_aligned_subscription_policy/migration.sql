-- Non-destructive migration for Website-Aligned Subscription Policy (WEBSITE_ALIGNED_V2)

-- 1. Add monthlyBidLimit and policyVersion to plans
ALTER TABLE "plans"
  ADD COLUMN IF NOT EXISTS "monthlyBidLimit" INTEGER,
  ADD COLUMN IF NOT EXISTS "policyVersion" TEXT NOT NULL DEFAULT 'LEGACY_V1';

-- 2. Add versioned policy & Enterprise custom override columns to organizations
ALTER TABLE "organizations"
  ADD COLUMN IF NOT EXISTS "entitlementPolicyVersion" TEXT NOT NULL DEFAULT 'WEBSITE_ALIGNED_V2',
  ADD COLUMN IF NOT EXISTS "customMaxEmployees" INTEGER,
  ADD COLUMN IF NOT EXISTS "customEmployeesUnlimited" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "customMaxSuperAdmins" INTEGER,
  ADD COLUMN IF NOT EXISTS "customSuperAdminsUnlimited" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "customStorageMb" INTEGER,
  ADD COLUMN IF NOT EXISTS "customStorageUnlimited" BOOLEAN NOT NULL DEFAULT false;

-- Preserve existing organizations on LEGACY_V1 until explicitly migrated
UPDATE "organizations"
SET "entitlementPolicyVersion" = 'LEGACY_V1'
WHERE "entitlementPolicyVersion" = 'WEBSITE_ALIGNED_V2';

-- 3. Create durable monthly RFQ publication usage ledger
CREATE TABLE IF NOT EXISTS "organization_bid_usage_events" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "rfqId" TEXT NOT NULL,
  "usageWindowKey" TEXT NOT NULL,
  "consumedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "organization_bid_usage_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "organization_bid_usage_events_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "organization_bid_usage_events_organizationId_rfqId_key"
  ON "organization_bid_usage_events"("organizationId", "rfqId");

CREATE INDEX IF NOT EXISTS "organization_bid_usage_events_organizationId_usageWindowKey_idx"
  ON "organization_bid_usage_events"("organizationId", "usageWindowKey");

-- 4. Align active plan catalog to WEBSITE_ALIGNED_V2
UPDATE "plans"
SET
  "maxVendors" = NULL,
  "maxSuperAdmins" = 1,
  "maxEmployees" = 2,
  "monthlyBidLimit" = 250,
  "supportTier" = '24h',
  "policyVersion" = 'WEBSITE_ALIGNED_V2',
  "featureVendorPortal" = true,
  "featureRfq" = true,
  "featureBidSubmission" = true,
  "featureNegotiations" = true,
  "featureBudget" = true,
  "featurePurchaseOrders" = true,
  "featureApprovalWorkflow" = true,
  "featureAdvancedAnalytics" = true,
  "featureEmailNotifications" = true,
  "featureReminders" = true,
  "featureAuditLogs" = true,
  "featureRbac" = true,
  "featureMfa" = true
WHERE "code" = 'BASIC';

UPDATE "plans"
SET
  "maxVendors" = NULL,
  "maxSuperAdmins" = 2,
  "maxEmployees" = 5,
  "monthlyBidLimit" = 500,
  "supportTier" = '24h',
  "policyVersion" = 'WEBSITE_ALIGNED_V2',
  "featureVendorPortal" = true,
  "featureRfq" = true,
  "featureBidSubmission" = true,
  "featureNegotiations" = true,
  "featureBudget" = true,
  "featurePurchaseOrders" = true,
  "featureApprovalWorkflow" = true,
  "featureAdvancedAnalytics" = true,
  "featureEmailNotifications" = true,
  "featureReminders" = true,
  "featureAuditLogs" = true,
  "featureRbac" = true,
  "featureMfa" = true
WHERE "code" = 'BUSINESS';

UPDATE "plans"
SET
  "maxVendors" = NULL,
  "maxSuperAdmins" = NULL,
  "maxEmployees" = NULL,
  "monthlyBidLimit" = NULL,
  "supportTier" = '2h',
  "policyVersion" = 'WEBSITE_ALIGNED_V2',
  "featureVendorPortal" = true,
  "featureRfq" = true,
  "featureBidSubmission" = true,
  "featureNegotiations" = true,
  "featureBudget" = true,
  "featurePurchaseOrders" = true,
  "featureApprovalWorkflow" = true,
  "featureAdvancedAnalytics" = true,
  "featureEmailNotifications" = true,
  "featureReminders" = true,
  "featureAuditLogs" = true,
  "featureRbac" = true,
  "featureMfa" = true
WHERE "code" = 'ENTERPRISE';
