-- Retire v4 (999/2499/4999) and restore v3 pricing (24999/49999/99999 excl. GST):
-- Monthly (excl. GST): BASIC ₹24,999, BUSINESS ₹49,999, ENTERPRISE ₹99,999
-- Yearly (excl. GST, 5% annual discount): BASIC ₹2,84,988.60, BUSINESS ₹5,69,988.60, ENTERPRISE ₹11,39,988.60
-- Razorpay amountMinor (incl. 18% GST): 2949882, 33628655, 5899882, 67258655, 11799882, 134518655

UPDATE plan_prices AS pp
SET "effectiveUntil" = (NOW() AT TIME ZONE 'UTC'),
    "updatedAt" = (NOW() AT TIME ZONE 'UTC')
FROM plans AS p
WHERE p.id = pp."planId"
  AND p.code IN ('BASIC', 'BUSINESS', 'ENTERPRISE')
  AND pp."isApproved" = TRUE
  AND pp."effectiveUntil" IS NULL
  AND pp."razorpayPlanId" IN (
    'plan_UBsx14TXLdiEdB',
    'plan_UBsx1PPXN830Ht',
    'plan_UBsx1hDQwJCLHh',
    'plan_UBsx21wFPLFeBr',
    'plan_UBsx2QyuJCTFt5',
    'plan_UBsx2m2RpYKPv3'
  );

UPDATE plan_prices AS pp
SET "effectiveUntil" = NULL,
    "isApproved" = TRUE,
    "updatedAt" = (NOW() AT TIME ZONE 'UTC')
FROM plans AS p
WHERE p.id = pp."planId"
  AND p.code IN ('BASIC', 'BUSINESS', 'ENTERPRISE')
  AND pp."razorpayPlanId" IN (
    'plan_UBrGlh4ZKG7pX5',
    'plan_UBrGm1b9Xuk8Iw',
    'plan_UBrGmKMWXgAgdY',
    'plan_UBrGmcWTkILaOv',
    'plan_UBrGmt3It1tDeM',
    'plan_UBrGnAdgbQBMPv'
  );

WITH target_prices(code, "interval", "grossMinor", "razorpayPlanId") AS (
  VALUES
    ('BASIC', 'MONTH'::"BillingInterval", 2949882, 'plan_UBrGlh4ZKG7pX5'),
    ('BASIC', 'YEAR'::"BillingInterval", 33628655, 'plan_UBrGm1b9Xuk8Iw'),
    ('BUSINESS', 'MONTH'::"BillingInterval", 5899882, 'plan_UBrGmKMWXgAgdY'),
    ('BUSINESS', 'YEAR'::"BillingInterval", 67258655, 'plan_UBrGmcWTkILaOv'),
    ('ENTERPRISE', 'MONTH'::"BillingInterval", 11799882, 'plan_UBrGmt3It1tDeM'),
    ('ENTERPRISE', 'YEAR'::"BillingInterval", 134518655, 'plan_UBrGnAdgbQBMPv')
)
INSERT INTO plan_prices (
  id,
  "planId",
  version,
  "interval",
  currency,
  "amountMinor",
  "listAmountMinor",
  "isApproved",
  "razorpayPlanId",
  "taxPolicy",
  "effectiveFrom",
  "effectiveUntil",
  "createdAt",
  "updatedAt"
)
SELECT
  gen_random_uuid()::text,
  p.id,
  COALESCE((SELECT MAX(existing.version) FROM plan_prices AS existing WHERE existing."planId" = p.id AND existing."interval" = tp."interval"), 0) + 1,
  tp."interval",
  'INR',
  tp."grossMinor",
  NULL,
  TRUE,
  tp."razorpayPlanId",
  jsonb_build_object(
    'pricingMode', 'INCLUSIVE',
    'taxRateBps', 1800,
    'taxPolicyRef', 'GST-18',
    'approvalStatus', 'APPROVED'
  ),
  (NOW() AT TIME ZONE 'UTC'),
  NULL,
  (NOW() AT TIME ZONE 'UTC'),
  (NOW() AT TIME ZONE 'UTC')
FROM target_prices AS tp
JOIN plans AS p ON p.code = tp.code
WHERE NOT EXISTS (
  SELECT 1
  FROM plan_prices AS existing
  WHERE existing."razorpayPlanId" = tp."razorpayPlanId"
);
