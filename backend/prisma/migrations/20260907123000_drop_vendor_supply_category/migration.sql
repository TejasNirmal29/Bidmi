-- Ensure every vendor has at least primary category in the array before dropping the scalar.
UPDATE "vendors"
SET "supplyCategories" = ARRAY["supplyCategory"]
WHERE ("supplyCategories" IS NULL OR cardinality("supplyCategories") = 0)
  AND "supplyCategory" IS NOT NULL
  AND btrim("supplyCategory") <> '';

-- Prefer keeping existing array; if primary was missing from array, prepend it.
UPDATE "vendors"
SET "supplyCategories" = ARRAY["supplyCategory"] || "supplyCategories"
WHERE "supplyCategory" IS NOT NULL
  AND btrim("supplyCategory") <> ''
  AND NOT ("supplyCategory" = ANY ("supplyCategories"));

DROP INDEX IF EXISTS "vendors_supplyCategory_idx";
ALTER TABLE "vendors" DROP COLUMN IF EXISTS "supplyCategory";

-- Speed up category membership filters (has / overlap).
CREATE INDEX IF NOT EXISTS "vendors_supplyCategories_gin_idx"
  ON "vendors" USING GIN ("supplyCategories");
