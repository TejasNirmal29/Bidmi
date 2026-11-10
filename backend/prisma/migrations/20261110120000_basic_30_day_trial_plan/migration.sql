-- Advertise the approved 30-calendar-day BASIC trial on the public plan.
-- This does not create subscriptions, prices, payments, or enable billing.
UPDATE plans
SET "trialDurationDays" = 30,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE code = 'BASIC'
  AND "isInternal" = false
  AND "isActive" = true
  AND "trialDurationDays" IS DISTINCT FROM 30;