-- Current approved public plan prices follow the approved BID MI inclusive GST policy.
-- Legacy active rows had no taxPolicy, which made upgrade quote comparison impossible.
UPDATE plan_prices AS pp
SET "taxPolicy" = jsonb_build_object(
  'pricingMode', 'INCLUSIVE',
  'taxRateBps', 1800,
  'taxPolicyRef', 'GST-18',
  'approvalStatus', 'APPROVED'
), "updatedAt" = NOW()
FROM plans AS p
WHERE p.id = pp."planId"
  AND p.code IN ('BASIC', 'BUSINESS', 'ENTERPRISE')
  AND p."isActive" = TRUE
  AND pp."isApproved" = TRUE
  AND pp."effectiveFrom" IS NOT NULL
  AND pp."effectiveFrom" <= NOW()
  AND (pp."effectiveUntil" IS NULL OR pp."effectiveUntil" > NOW())
  AND pp."taxPolicy" IS NULL;
