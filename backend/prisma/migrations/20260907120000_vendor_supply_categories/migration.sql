-- Dedicated multi supply categories for buyer directory (separate from vendor free-form productCategories).
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "supplyCategories" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Backfill from primary supplyCategory where empty.
UPDATE "vendors"
SET "supplyCategories" = ARRAY["supplyCategory"]
WHERE ("supplyCategories" IS NULL OR cardinality("supplyCategories") = 0)
  AND "supplyCategory" IS NOT NULL
  AND btrim("supplyCategory") <> '';
