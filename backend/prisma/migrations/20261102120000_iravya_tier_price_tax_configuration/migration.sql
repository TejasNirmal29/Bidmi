CREATE TYPE "IravyaProcurementTaxRuleStatus" AS ENUM ('DRAFT', 'APPROVED', 'RETIRED');
CREATE TYPE "IravyaOfferFinancialModel" AS ENUM ('LEGACY_SEPARATE_COST', 'SHARED_UNIT_PRICE');

CREATE TABLE "iravya_procurement_tax_rules" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "classification" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "gst_percent" DECIMAL(5,2) NOT NULL,
  "is_exempt" BOOLEAN NOT NULL DEFAULT false,
  "status" "IravyaProcurementTaxRuleStatus" NOT NULL DEFAULT 'DRAFT',
  "approval_reference" TEXT,
  "effective_from" TIMESTAMPTZ(6),
  "effective_until" TIMESTAMPTZ(6),
  "created_by_user_id" TEXT NOT NULL,
  "approved_by_user_id" TEXT,
  "approved_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "iravya_procurement_tax_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "iravya_procurement_tax_rules_gst_percent_check" CHECK ("gst_percent" >= 0 AND "gst_percent" <= 100),
  CONSTRAINT "iravya_procurement_tax_rules_exempt_rate_check" CHECK (NOT "is_exempt" OR "gst_percent" = 0),
  CONSTRAINT "iravya_procurement_tax_rules_effective_period_check" CHECK ("effective_until" IS NULL OR "effective_from" IS NULL OR "effective_until" > "effective_from"),
  CONSTRAINT "iravya_procurement_tax_rules_approval_check" CHECK (
    ("status" = 'APPROVED' AND NULLIF(BTRIM("approval_reference"), '') IS NOT NULL AND "approved_by_user_id" IS NOT NULL AND "approved_at" IS NOT NULL AND "approved_by_user_id" <> "created_by_user_id")
    OR ("status" <> 'APPROVED' AND "approved_by_user_id" IS NULL AND "approved_at" IS NULL)
  ),
  CONSTRAINT "iravya_procurement_tax_rules_created_by_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "iravya_procurement_tax_rules_approved_by_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "iravya_procurement_tax_rules_code_key" ON "iravya_procurement_tax_rules"("code");
CREATE INDEX "iravya_procurement_tax_rules_status_effective_from_effective_until_idx" ON "iravya_procurement_tax_rules"("status", "effective_from", "effective_until");

ALTER TABLE "iravya_service_item_offers"
  ADD COLUMN "vendor_id" TEXT,
  ADD COLUMN "financial_model" "IravyaOfferFinancialModel" NOT NULL DEFAULT 'LEGACY_SEPARATE_COST',
  ADD COLUMN "gst_inclusive" BOOLEAN,
  ADD COLUMN "tax_rule_id" TEXT;
ALTER TABLE "iravya_service_item_offers"
  ADD CONSTRAINT "iravya_service_item_offers_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "iravya_service_item_offers_tax_rule_id_fkey" FOREIGN KEY ("tax_rule_id") REFERENCES "iravya_procurement_tax_rules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "iravya_service_item_offers_vendor_id_idx" ON "iravya_service_item_offers"("vendor_id");
CREATE INDEX "iravya_service_item_offers_tax_rule_id_idx" ON "iravya_service_item_offers"("tax_rule_id");

ALTER TABLE "purchase_order_lines"
  ADD COLUMN "gst_inclusive" BOOLEAN,
  ADD COLUMN "tax_classification" TEXT,
  ADD COLUMN "tax_rule_code" TEXT,
  ADD COLUMN "is_tax_exempt" BOOLEAN;
