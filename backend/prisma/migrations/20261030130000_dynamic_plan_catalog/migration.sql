CREATE TYPE "PlanPublicationStatus" AS ENUM ('DRAFT', 'PUBLIC', 'HIDDEN', 'ARCHIVED');

ALTER TABLE "plans"
  ADD COLUMN "publicationStatus" "PlanPublicationStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "isDefault" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "trialDurationDays" INTEGER,
  ADD COLUMN "salesAssisted" BOOLEAN NOT NULL DEFAULT false;

-- Ensure canonical public plans exist on upgraded databases. Existing plan
-- rows and edits are preserved by the unique-code conflict policy.
INSERT INTO "plans" (
  "id", "code", "name", "description", "supportTier", "sortOrder",
  "maxVendors", "maxSuperAdmins", "maxEmployees", "storageMb",
  "featureVendorPortal", "featureRfq", "featureBidSubmission", "featureNegotiations",
  "featureBudget", "featurePurchaseOrders", "featureApprovalWorkflow", "featureAdvancedAnalytics",
  "featureEmailNotifications", "featureReminders", "featureAuditLogs", "featureRbac",
  "featureMfa", "featureWhiteLabel", "isActive", "isInternal", "publicationStatus",
  "isDefault", "trialDurationDays", "salesAssisted", "createdAt", "updatedAt"
)
VALUES
  (gen_random_uuid()::text, 'BASIC', 'Basic', 'Starter plan for small procurement teams.', NULL, 0,
   25, 1, 3, NULL, true, true, true, false, false, false, false, false, true, false, false, true, true, false,
   true, false, 'PUBLIC', false, 30, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'BUSINESS', 'Business', 'Advanced procurement workflows for growing teams.', '24h', 1,
   1000, 3, 10, NULL, true, true, true, true, true, true, true, true, true, true, true, true, true, false,
   true, false, 'PUBLIC', false, NULL, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'ENTERPRISE', 'Enterprise', 'Customized procurement automation with sales-assisted activation.', 'custom', 2,
   NULL, NULL, NULL, NULL, true, true, true, true, true, true, true, true, true, true, true, true, true, true,
   true, false, 'PUBLIC', false, NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

-- Preserve existing customer-facing canonical plans and internal plan behavior.
UPDATE "plans"
SET "publicationStatus" = CASE
  WHEN "isInternal" THEN 'HIDDEN'::"PlanPublicationStatus"
  WHEN "isActive" THEN 'PUBLIC'::"PlanPublicationStatus"
  ELSE 'ARCHIVED'::"PlanPublicationStatus"
END;

-- Make Basic the default catalog card and align its published trial and the
-- Enterprise sales route. This changes plan catalog metadata only.
UPDATE "plans"
SET "isDefault" = ("code" = 'BASIC'),
    "trialDurationDays" = CASE WHEN "code" = 'BASIC' THEN 30 ELSE "trialDurationDays" END,
    "salesAssisted" = CASE WHEN "code" = 'ENTERPRISE' THEN true ELSE "salesAssisted" END
WHERE "code" IN ('BASIC', 'BUSINESS', 'ENTERPRISE') AND "isInternal" = false;

ALTER TABLE "plans"
  ADD CONSTRAINT "plans_trial_duration_days_check"
  CHECK ("trialDurationDays" IS NULL OR "trialDurationDays" BETWEEN 1 AND 365);

CREATE UNIQUE INDEX "plans_one_public_default_idx"
  ON "plans" ("isDefault")
  WHERE "isDefault" = true AND "publicationStatus" = 'PUBLIC' AND "isInternal" = false;

ALTER TABLE "plan_procurement_entitlements"
  ADD COLUMN "offerTiers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "plan_procurement_entitlements"
  ADD CONSTRAINT "plan_procurement_offer_tiers_check"
  CHECK ("offerTiers" <@ ARRAY['L1','L2','L3']::TEXT[]);

-- Create missing default mappings and keep the legacy tiers mapped to the
-- published offer bundles. These are catalog mappings only; no organization
-- entitlement or subscription row is changed here.
INSERT INTO "plan_procurement_entitlements" (
  "id", "planId", "enabled", "tier", "monthlyRequestLimit", "catalogIndustries",
  "allowVendorNameVisibility", "offerTiers", "createdAt", "updatedAt"
)
SELECT gen_random_uuid()::text, p."id", true,
  CASE p."code" WHEN 'BASIC' THEN 'SILVER'::"IravyaProcurementTier"
    WHEN 'BUSINESS' THEN 'GOLD'::"IravyaProcurementTier"
    WHEN 'ENTERPRISE' THEN 'DIAMOND'::"IravyaProcurementTier" END,
  CASE p."code" WHEN 'BASIC' THEN 15 WHEN 'BUSINESS' THEN 25 WHEN 'ENTERPRISE' THEN 50 END,
  ARRAY[]::TEXT[], false,
  CASE p."code" WHEN 'BASIC' THEN ARRAY['L1']::TEXT[]
    WHEN 'BUSINESS' THEN ARRAY['L1','L2']::TEXT[]
    WHEN 'ENTERPRISE' THEN ARRAY['L1','L2','L3']::TEXT[] END,
  CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "plans" p
WHERE p."code" IN ('BASIC', 'BUSINESS', 'ENTERPRISE') AND p."isInternal" = false
ON CONFLICT ("planId") DO NOTHING;

UPDATE "plan_procurement_entitlements" entitlement
SET "offerTiers"=CASE plan."code"
  WHEN 'BASIC' THEN ARRAY['L1']::TEXT[]
  WHEN 'BUSINESS' THEN ARRAY['L1','L2']::TEXT[]
  WHEN 'ENTERPRISE' THEN ARRAY['L1','L2','L3']::TEXT[]
  ELSE entitlement."offerTiers" END,
  "updatedAt"=CURRENT_TIMESTAMP
FROM "plans" plan
WHERE entitlement."planId"=plan."id" AND plan."code" IN ('BASIC','BUSINESS','ENTERPRISE')
  AND cardinality(entitlement."offerTiers")=0;

UPDATE "plan_procurement_entitlements" entitlement
SET "tier"='DIAMOND'::"IravyaProcurementTier", "offerTiers"=ARRAY['L1','L2','L3']::TEXT[], "updatedAt"=CURRENT_TIMESTAMP
FROM "plans" plan
WHERE entitlement."planId"=plan."id" AND plan."code"='ENTERPRISE' AND plan."isInternal"=false;

-- Persist the supplied INR proposal amounts as non-approved, unlinked draft
-- versions. Never replace an existing version or make these prices chargeable.
WITH proposed(plan_code, plan_interval, amount_minor) AS (
  VALUES
    ('BASIC','MONTH',199900), ('BASIC','YEAR',1999000),
    ('BUSINESS','MONTH',599900), ('BUSINESS','YEAR',5999000),
    ('ENTERPRISE','MONTH',1499900), ('ENTERPRISE','YEAR',14999000)
), missing AS (
  SELECT p."id" AS "planId", proposed.plan_interval::"BillingInterval" AS interval, proposed.amount_minor AS amount
  FROM proposed JOIN "plans" p ON p."code"=proposed.plan_code AND p."isInternal"=false
  WHERE NOT EXISTS (
    SELECT 1 FROM "plan_prices" existing
    WHERE existing."planId"=p."id" AND existing."interval"=proposed.plan_interval::"BillingInterval"
      AND existing.currency='INR' AND existing."amountMinor"=proposed.amount_minor
      AND existing."isApproved"=false AND existing."razorpayPlanId" IS NULL AND existing."effectiveFrom" IS NULL
  )
)
INSERT INTO "plan_prices" (
  "id", "planId", "version", "interval", "currency", "amountMinor", "isApproved",
  "razorpayPlanId", "taxPolicy", "effectiveFrom", "effectiveUntil", "createdAt", "updatedAt"
)
SELECT gen_random_uuid()::text, missing."planId",
  (SELECT COALESCE(MAX(previous."version"),0)+1 FROM "plan_prices" previous
   WHERE previous."planId"=missing."planId" AND previous."interval"=missing.interval),
  missing.interval, 'INR', missing.amount, false, NULL,
  '{"pricingTreatment":"GST_EXCLUDED","approvalStatus":"PENDING"}'::jsonb,
  NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM missing;

-- No organization subscription, legacy Procurement authorization, customer
-- account, or payment record is modified by this migration.
