ALTER TABLE "iravya_service_requests"
ADD COLUMN "availableOfferTiers" "IravyaOfferTier"[] NOT NULL DEFAULT ARRAY[]::"IravyaOfferTier"[];

-- Preserve the plan's tier entitlement for requests already in the procurement workflow.
UPDATE "iravya_service_requests" AS request
SET "availableOfferTiers" = CASE subscription."tier"
  WHEN 'TRIAL' THEN ARRAY['L1']::"IravyaOfferTier"[]
  WHEN 'SILVER' THEN ARRAY['L1']::"IravyaOfferTier"[]
  WHEN 'GOLD' THEN ARRAY['L1', 'L2']::"IravyaOfferTier"[]
  WHEN 'PLATINUM' THEN ARRAY['L1', 'L2', 'L3']::"IravyaOfferTier"[]
END
FROM "iravya_procurement_subscriptions" AS subscription
WHERE request."organizationId" = subscription."organizationId"
  AND request."status" IN (
    'APPROVED',
    'DELIVERY_FAILED',
    'SENT_TO_RIPL',
    'RESPONSE_RECEIVED',
    'OFFER_SELECTED',
    'IN_PROGRESS',
    'COMPLETED'
  );
