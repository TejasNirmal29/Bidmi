-- Multi-tenant SaaS: plans, organizations, row isolation, drop PlatformConfig singleton.

-- 1. Enum
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'PLATFORM_SUPER_ADMIN';

-- 2. Catalog + tenants
CREATE TABLE "plans" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "supportTier" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "maxVendors" INTEGER,
    "maxSuperAdmins" INTEGER,
    "maxEmployees" INTEGER,
    "storageMb" INTEGER,
    "featureVendorPortal" BOOLEAN NOT NULL DEFAULT true,
    "featureRfq" BOOLEAN NOT NULL DEFAULT true,
    "featureBidSubmission" BOOLEAN NOT NULL DEFAULT true,
    "featureNegotiations" BOOLEAN NOT NULL DEFAULT true,
    "featureBudget" BOOLEAN NOT NULL DEFAULT true,
    "featurePurchaseOrders" BOOLEAN NOT NULL DEFAULT false,
    "featureApprovalWorkflow" BOOLEAN NOT NULL DEFAULT true,
    "featureAdvancedAnalytics" BOOLEAN NOT NULL DEFAULT true,
    "featureEmailNotifications" BOOLEAN NOT NULL DEFAULT true,
    "featureReminders" BOOLEAN NOT NULL DEFAULT true,
    "featureAuditLogs" BOOLEAN NOT NULL DEFAULT true,
    "featureRbac" BOOLEAN NOT NULL DEFAULT true,
    "featureMfa" BOOLEAN NOT NULL DEFAULT true,
    "featureWhiteLabel" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "plans_code_key" ON "plans"("code");

CREATE TABLE "organizations" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "planId" TEXT NOT NULL,
    "storageUsedBytes" BIGINT NOT NULL DEFAULT 0,
    "companyName" TEXT NOT NULL DEFAULT 'My Company',
    "companyAddress" TEXT,
    "companyCity" TEXT,
    "companyState" TEXT,
    "companyPincode" TEXT,
    "companyPhone" TEXT,
    "companyGstNumber" TEXT,
    "companyContactName" TEXT,
    "companyLogoUrl" TEXT,
    "poLetterheadUrl" TEXT,
    "poFooterImageUrl" TEXT,
    "poRequireApproval" BOOLEAN NOT NULL DEFAULT true,
    "poApprovalThreshold" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "poDefaultTerms" TEXT,
    "defaultCurrency" TEXT NOT NULL DEFAULT 'INR',
    "defaultGstPercent" DECIMAL(5,2) NOT NULL DEFAULT 18,
    "rfqCodePrefix" TEXT NOT NULL DEFAULT 'RFQ',
    "poCodePrefix" TEXT NOT NULL DEFAULT 'PO',
    "vendorCodePrefix" TEXT NOT NULL DEFAULT 'VEN',
    "quotationCodePrefix" TEXT NOT NULL DEFAULT 'QUO',
    "submissionReminderLeadHours" INTEGER NOT NULL DEFAULT 24,
    "allowVendorSelfRegistration" BOOLEAN NOT NULL DEFAULT false,
    "defaultNegotiationMaxRounds" INTEGER NOT NULL DEFAULT 3,
    "requireMfaBuyers" BOOLEAN NOT NULL DEFAULT false,
    "requireMfaVendors" BOOLEAN NOT NULL DEFAULT false,
    "rfqCategories" TEXT[] DEFAULT ARRAY['IT Hardware','IT Services','Software','Office Supplies','Logistics','Consulting','Furniture','Marketing','HR Services']::TEXT[],
    "departments" TEXT[] DEFAULT ARRAY['IT','Finance','Admin','Operations','HR','Strategy','Marketing','Procurement']::TEXT[],
    "departmentCategories" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "organizations_slug_key" ON "organizations"("slug");
CREATE INDEX "organizations_status_idx" ON "organizations"("status");
CREATE INDEX "organizations_planId_idx" ON "organizations"("planId");

ALTER TABLE "organizations" ADD CONSTRAINT "organizations_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "plans" (
  "id","code","name","description","supportTier","sortOrder",
  "maxVendors","maxSuperAdmins","maxEmployees","storageMb",
  "featureVendorPortal","featureRfq","featureBidSubmission","featureNegotiations",
  "featureBudget","featurePurchaseOrders","featureApprovalWorkflow","featureAdvancedAnalytics",
  "featureEmailNotifications","featureReminders","featureAuditLogs","featureRbac","featureMfa","featureWhiteLabel",
  "isActive","createdAt","updatedAt"
) VALUES
(
  'plan_business','BUSINESS','Business',
  'Designed for growing organizations managing multiple vendors & tenders.',
  '48h',1,1000,2,10,51200,
  true,true,true,true,true,false,true,true,true,true,true,true,true,false,
  true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
),
(
  'plan_enterprise','ENTERPRISE','Enterprise',
  'Built for enterprises requiring complete procurement automation.',
  '8x5',2,NULL,NULL,NULL,NULL,
  true,true,true,true,true,true,true,true,true,true,true,true,true,true,
  true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
);

INSERT INTO "organizations" (
  "id","name","slug","status","planId","storageUsedBytes",
  "companyName","companyAddress","companyCity","companyState","companyPincode",
  "companyPhone","companyGstNumber","companyContactName","companyLogoUrl",
  "poLetterheadUrl","poFooterImageUrl","poRequireApproval","poApprovalThreshold","poDefaultTerms",
  "defaultCurrency","defaultGstPercent","rfqCodePrefix","poCodePrefix","vendorCodePrefix","quotationCodePrefix",
  "submissionReminderLeadHours","allowVendorSelfRegistration","defaultNegotiationMaxRounds",
  "requireMfaBuyers","requireMfaVendors","rfqCategories","departments","departmentCategories",
  "createdAt","updatedAt"
)
SELECT
  'org_default_bidmi',
  COALESCE(pc."companyName", 'Iravya Enterprises Ltd'),
  'default',
  'ACTIVE',
  'plan_business',
  0,
  COALESCE(pc."companyName", 'My Company'),
  pc."companyAddress",
  pc."companyCity",
  pc."companyState",
  pc."companyPincode",
  pc."companyPhone",
  pc."companyGstNumber",
  pc."companyContactName",
  pc."companyLogoUrl",
  pc."poLetterheadUrl",
  pc."poFooterImageUrl",
  COALESCE(pc."poRequireApproval", true),
  COALESCE(pc."poApprovalThreshold", 0),
  pc."poDefaultTerms",
  COALESCE(pc."defaultCurrency", 'INR'),
  COALESCE(pc."defaultGstPercent", 18),
  COALESCE(pc."rfqCodePrefix", 'RFQ'),
  COALESCE(pc."poCodePrefix", 'PO'),
  COALESCE(pc."vendorCodePrefix", 'VEN'),
  COALESCE(pc."quotationCodePrefix", 'QUO'),
  COALESCE(pc."submissionReminderLeadHours", 24),
  COALESCE(pc."allowVendorSelfRegistration", false),
  COALESCE(pc."defaultNegotiationMaxRounds", 3),
  COALESCE(pc."requireMfaBuyers", false),
  COALESCE(pc."requireMfaVendors", false),
  COALESCE(pc."rfqCategories", ARRAY[]::TEXT[]),
  COALESCE(pc."departments", ARRAY[]::TEXT[]),
  COALESCE(pc."departmentCategories", '{}'::JSONB),
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM (SELECT 1) AS _seed
LEFT JOIN "platform_config" pc ON pc."id" = 1;

-- If platform_config was empty, still ensure default org exists
INSERT INTO "organizations" (
  "id","name","slug","status","planId","companyName","createdAt","updatedAt"
)
SELECT 'org_default_bidmi','Iravya Enterprises Ltd','default','ACTIVE','plan_business','Iravya Enterprises Ltd',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "organizations" WHERE "id" = 'org_default_bidmi');

-- 3. Tenant columns (nullable first)
ALTER TABLE "users" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "vendors" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "rfqs" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "quotations" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "negotiations" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "purchase_orders" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "audit_logs" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "notifications" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "department_budgets" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "entity_counters" ADD COLUMN "organizationId" TEXT;

UPDATE "users" SET "organizationId" = 'org_default_bidmi' WHERE "organizationId" IS NULL;
UPDATE "vendors" SET "organizationId" = 'org_default_bidmi' WHERE "organizationId" IS NULL;
UPDATE "rfqs" SET "organizationId" = 'org_default_bidmi' WHERE "organizationId" IS NULL;
UPDATE "quotations" SET "organizationId" = 'org_default_bidmi' WHERE "organizationId" IS NULL;
UPDATE "negotiations" SET "organizationId" = 'org_default_bidmi' WHERE "organizationId" IS NULL;
UPDATE "purchase_orders" SET "organizationId" = 'org_default_bidmi' WHERE "organizationId" IS NULL;
UPDATE "audit_logs" SET "organizationId" = 'org_default_bidmi' WHERE "organizationId" IS NULL;
UPDATE "notifications" SET "organizationId" = 'org_default_bidmi' WHERE "organizationId" IS NULL;
UPDATE "department_budgets" SET "organizationId" = 'org_default_bidmi' WHERE "organizationId" IS NULL;
UPDATE "entity_counters" SET "organizationId" = 'org_default_bidmi' WHERE "organizationId" IS NULL;

ALTER TABLE "vendors" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "rfqs" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "quotations" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "negotiations" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "purchase_orders" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "department_budgets" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "entity_counters" ALTER COLUMN "organizationId" SET NOT NULL;

-- 4. Replace global uniques
DROP INDEX IF EXISTS "users_email_key";
CREATE UNIQUE INDEX "users_organizationId_email_key" ON "users"("organizationId", "email");
CREATE UNIQUE INDEX "users_platform_email_key" ON "users"("email") WHERE "organizationId" IS NULL;
CREATE INDEX "users_organizationId_idx" ON "users"("organizationId");
CREATE INDEX "users_email_idx" ON "users"("email");

DROP INDEX IF EXISTS "vendors_vendorCode_key";
DROP INDEX IF EXISTS "vendors_gstNumber_key";
DROP INDEX IF EXISTS "vendors_panNumber_key";
DROP INDEX IF EXISTS "vendors_primaryEmail_key";
DROP INDEX IF EXISTS "vendors_secondaryEmail_key";
CREATE UNIQUE INDEX "vendors_organizationId_vendorCode_key" ON "vendors"("organizationId", "vendorCode");
CREATE UNIQUE INDEX "vendors_organizationId_primaryEmail_key" ON "vendors"("organizationId", "primaryEmail");
CREATE INDEX "vendors_organizationId_idx" ON "vendors"("organizationId");

DROP INDEX IF EXISTS "rfqs_rfqCode_key";
CREATE UNIQUE INDEX "rfqs_organizationId_rfqCode_key" ON "rfqs"("organizationId", "rfqCode");
CREATE INDEX "rfqs_organizationId_idx" ON "rfqs"("organizationId");
CREATE INDEX "rfqs_organizationId_status_idx" ON "rfqs"("organizationId", "status");
CREATE INDEX "rfqs_organizationId_createdAt_idx" ON "rfqs"("organizationId", "createdAt");

DROP INDEX IF EXISTS "quotations_quotationCode_key";
CREATE UNIQUE INDEX "quotations_organizationId_quotationCode_key" ON "quotations"("organizationId", "quotationCode");
CREATE INDEX "quotations_organizationId_idx" ON "quotations"("organizationId");

CREATE INDEX "negotiations_organizationId_idx" ON "negotiations"("organizationId");

DROP INDEX IF EXISTS "purchase_orders_poCode_key";
CREATE UNIQUE INDEX "purchase_orders_organizationId_poCode_key" ON "purchase_orders"("organizationId", "poCode");
CREATE INDEX "purchase_orders_organizationId_idx" ON "purchase_orders"("organizationId");
CREATE INDEX "purchase_orders_organizationId_status_idx" ON "purchase_orders"("organizationId", "status");
CREATE INDEX "purchase_orders_organizationId_createdAt_idx" ON "purchase_orders"("organizationId", "createdAt");

CREATE INDEX "audit_logs_organizationId_idx" ON "audit_logs"("organizationId");
CREATE INDEX "audit_logs_organizationId_occurredAt_idx" ON "audit_logs"("organizationId", "occurredAt");
CREATE INDEX "notifications_organizationId_idx" ON "notifications"("organizationId");

DROP INDEX IF EXISTS "department_budgets_department_year_month_key";
CREATE UNIQUE INDEX "department_budgets_organizationId_department_year_month_key" ON "department_budgets"("organizationId", "department", "year", "month");
CREATE INDEX "department_budgets_organizationId_idx" ON "department_budgets"("organizationId");

ALTER TABLE "entity_counters" DROP CONSTRAINT "entity_counters_pkey";
ALTER TABLE "entity_counters" ADD CONSTRAINT "entity_counters_pkey" PRIMARY KEY ("organizationId", "entityType", "year");

-- 5. FKs
ALTER TABLE "users" ADD CONSTRAINT "users_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "negotiations" ADD CONSTRAINT "negotiations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "department_budgets" ADD CONSTRAINT "department_budgets_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "entity_counters" ADD CONSTRAINT "entity_counters_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 6. Organization status as enum (Prisma OrganizationStatus)
DO $$ BEGIN
  CREATE TYPE "OrganizationStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'TRIAL');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "organizations" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "organizations" ALTER COLUMN "status" TYPE "OrganizationStatus" USING ("status"::"OrganizationStatus");
ALTER TABLE "organizations" ALTER COLUMN "status" SET DEFAULT 'ACTIVE'::"OrganizationStatus";

DROP TABLE IF EXISTS "platform_config";
