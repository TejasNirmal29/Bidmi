-- Retire v3 and publish v4 with updated pricing:
-- Monthly (excl. GST): BASIC ₹999, BUSINESS ₹2,499, ENTERPRISE ₹4,999
-- Yearly (excl. GST, 5% annual discount): BASIC ₹11,388.60, BUSINESS ₹28,488.60, ENTERPRISE ₹56,988.60
-- Razorpay amountMinor (incl. 18% GST): 117882, 1343855, 294882, 3361655, 589882, 6724655

UPDATE plan_prices AS pp
SET "effectiveUntil" = (NOW() AT TIME ZONE 'UTC'),
    "updatedAt" = (NOW() AT TIME ZONE 'UTC')
FROM plans AS p
WHERE p.id = pp."planId"
  AND p.code IN ('BASIC', 'BUSINESS', 'ENTERPRISE')
  AND pp."isApproved" = TRUE
  AND pp."effectiveUntil" IS NULL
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
    ('BASIC', 'MONTH'::"BillingInterval", 117882, 'plan_UBsx14TXLdiEdB'),
    ('BASIC', 'YEAR'::"BillingInterval", 1343855, 'plan_UBsx1PPXN830Ht'),
    ('BUSINESS', 'MONTH'::"BillingInterval", 294882, 'plan_UBsx1hDQwJCLHh'),
    ('BUSINESS', 'YEAR'::"BillingInterval", 3361655, 'plan_UBsx21wFPLFeBr'),
    ('ENTERPRISE', 'MONTH'::"BillingInterval", 589882, 'plan_UBsx2QyuJCTFt5'),
    ('ENTERPRISE', 'YEAR'::"BillingInterval", 6724655, 'plan_UBsx2m2RpYKPv3')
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
