-- Negotiations replace clarifications during open bidding.
DROP TABLE IF EXISTS "clarifications";
DROP TYPE IF EXISTS "ClarificationStatus";

ALTER TABLE "rfqs" DROP COLUMN IF EXISTS "allowClarifications";
