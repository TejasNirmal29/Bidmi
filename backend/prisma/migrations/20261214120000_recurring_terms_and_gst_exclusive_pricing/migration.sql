-- Preserve existing v1 plan_prices, subscriptions, payments, and history.
-- Retire the 6 v1 Razorpay Test Mode prices as of NOW() and publish v2
-- GST-exclusive prices (5% annual discount: yearly = monthly * 12 * 0.95).

UPDATE plan_prices AS pp
SET "effectiveUntil" = NOW(),
    "updatedAt" = NOW()
FROM plans AS p
WHERE p.id = pp."planId"
  AND p.code IN ('BASIC', 'BUSINESS', 'ENTERPRISE')
  AND pp."isApproved" = TRUE
  AND pp."effectiveUntil" IS NULL
  AND pp."razorpayPlanId" IN (
    'plan_Tvc4oiPXLmRGAv',
    'plan_Tvc75n4yVR7qjF',
    'plan_Tvc97TN170jln4',
    'plan_TvcBEI2cTJOFAs',
    'plan_TvcE02k1frJswL',
    'plan_TvcGQZNV9Ss9Nc'
  );

WITH target_prices(code, "interval", "amountMinor", "razorpayPlanId") AS (
  VALUES
    ('BASIC', 'MONTH'::"BillingInterval", 2499900, 'plan_UBqH9mOdWdxg1M'),
    ('BASIC', 'YEAR'::"BillingInterval", 28498860, 'plan_UBqHA7jo8bptqg'),
    ('BUSINESS', 'MONTH'::"BillingInterval", 4999900, 'plan_UBqHAPPnu2SiW2'),
    ('BUSINESS', 'YEAR'::"BillingInterval", 56998860, 'plan_UBqHAg9ZeXAgvF'),
    ('ENTERPRISE', 'MONTH'::"BillingInterval", 9999900, 'plan_UBqHAyeXOo2uAt'),
    ('ENTERPRISE', 'YEAR'::"BillingInterval", 113998860, 'plan_UBqHBHqjE32PVd')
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
  tp."amountMinor",
  NULL,
  TRUE,
  tp."razorpayPlanId",
  jsonb_build_object(
    'pricingMode', 'EXCLUSIVE',
    'pricingTreatment', 'GST_EXCLUDED',
    'approvalStatus', 'APPROVED',
    'taxRateBps', NULL
  ),
  NOW(),
  NULL,
  NOW(),
  NOW()
FROM target_prices AS tp
JOIN plans AS p ON p.code = tp.code
WHERE NOT EXISTS (
  SELECT 1
  FROM plan_prices AS existing
  WHERE existing."razorpayPlanId" = tp."razorpayPlanId"
);
