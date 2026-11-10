CREATE TABLE "plan_procurement_entitlements" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "tier" "IravyaProcurementTier" NOT NULL,
    "monthlyRequestLimit" INTEGER,
    "catalogIndustries" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "allowVendorNameVisibility" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "plan_procurement_entitlements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "plan_procurement_entitlements_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "plan_procurement_entitlements_limit_check" CHECK ("monthlyRequestLimit" IS NULL OR "monthlyRequestLimit" > 0)
);

CREATE UNIQUE INDEX "plan_procurement_entitlements_planId_key" ON "plan_procurement_entitlements"("planId");

-- Attach the legacy Procurement tier and matching existing quota defaults to
-- canonical Core plans. Catalog selection and vendor-name visibility remain
-- explicitly configurable and off by default. Existing organization records
-- are untouched by this migration.
INSERT INTO "plan_procurement_entitlements" (
    "id", "planId", "enabled", "tier", "monthlyRequestLimit",
    "catalogIndustries", "allowVendorNameVisibility", "createdAt", "updatedAt"
)
SELECT
    gen_random_uuid()::text,
    p."id",
    true,
    CASE p."code"
      WHEN 'BASIC' THEN 'SILVER'::"IravyaProcurementTier"
      WHEN 'BUSINESS' THEN 'GOLD'::"IravyaProcurementTier"
      WHEN 'ENTERPRISE' THEN 'PLATINUM'::"IravyaProcurementTier"
    END,
    CASE p."code" WHEN 'BASIC' THEN 15 WHEN 'BUSINESS' THEN 25 WHEN 'ENTERPRISE' THEN 50 END,
    ARRAY[]::TEXT[],
    false,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "plans" p
WHERE p."code" IN ('BASIC', 'BUSINESS', 'ENTERPRISE') AND p."isInternal" = false
ON CONFLICT ("planId") DO NOTHING;
