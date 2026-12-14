-- Retire v2 (GST-exclusive Razorpay amounts) and publish v3 where
-- amountMinor is base + 18% GST (matching Razorpay checkout charge) and
-- listAmountMinor stores the base price excluding GST.

UPDATE plan_prices AS pp
SET "effectiveUntil" = (NOW() AT TIME ZONE 'UTC'),
    "updatedAt" = (NOW() AT TIME ZONE 'UTC')
FROM plans AS p
WHERE p.id = pp."planId"
  AND p.code IN ('BASIC', 'BUSINESS', 'ENTERPRISE')
  AND pp."isApproved" = TRUE
  AND pp."effectiveUntil" IS NULL
  AND pp."razorpayPlanId" IN (
    'plan_UBqH9mOdWdxg1M',
    'plan_UBqHA7jo8bptqg',
    'plan_UBqHAPPnu2SiW2',
    'plan_UBqHAg9ZeXAgvF',
    'plan_UBqHAyeXOo2uAt',
    'plan_UBqHBHqjE32PVd'
  );

WITH target_prices(code, "interval", "baseMinor", "grossMinor", "razorpayPlanId") AS (
  VALUES
    ('BASIC', 'MONTH'::"BillingInterval", 2499900, 2949882, 'plan_UBrGlh4ZKG7pX5'),
    ('BASIC', 'YEAR'::"BillingInterval", 28498860, 33628655, 'plan_UBrGm1b9Xuk8Iw'),
    ('BUSINESS', 'MONTH'::"BillingInterval", 4999900, 5899882, 'plan_UBrGmKMWXgAgdY'),
    ('BUSINESS', 'YEAR'::"BillingInterval", 56998860, 67258655, 'plan_UBrGmcWTkILaOv'),
    ('ENTERPRISE', 'MONTH'::"BillingInterval", 9999900, 11799882, 'plan_UBrGmt3It1tDeM'),
    ('ENTERPRISE', 'YEAR'::"BillingInterval", 113998860, 134518655, 'plan_UBrGnAdgbQBMPv')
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
