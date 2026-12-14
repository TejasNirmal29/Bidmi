-- Ensure v1 effectiveUntil and v2 effectiveFrom are stored in UTC
-- regardless of Postgres session timezone (timestamp without time zone).

UPDATE plan_prices
SET "effectiveUntil" = (NOW() AT TIME ZONE 'UTC'),
    "updatedAt" = (NOW() AT TIME ZONE 'UTC')
WHERE "razorpayPlanId" IN (
  'plan_Tvc4oiPXLmRGAv',
  'plan_Tvc75n4yVR7qjF',
  'plan_Tvc97TN170jln4',
  'plan_TvcBEI2cTJOFAs',
  'plan_TvcE02k1frJswL',
  'plan_TvcGQZNV9Ss9Nc'
);

UPDATE plan_prices
SET "effectiveFrom" = (NOW() AT TIME ZONE 'UTC'),
    "updatedAt" = (NOW() AT TIME ZONE 'UTC')
WHERE "razorpayPlanId" IN (
  'plan_UBqH9mOdWdxg1M',
  'plan_UBqHA7jo8bptqg',
  'plan_UBqHAPPnu2SiW2',
  'plan_UBqHAg9ZeXAgvF',
  'plan_UBqHAyeXOo2uAt',
  'plan_UBqHBHqjE32PVd'
);
