-- White Label is no longer part of any customer plan.
-- Keep the legacy column for compatibility, but remove the entitlement.
UPDATE plans
SET "featureWhiteLabel" = FALSE
WHERE "featureWhiteLabel" IS DISTINCT FROM FALSE;
