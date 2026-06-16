-- Deactivate legacy VIEWER buyer accounts and promote to staff for any active rows.
UPDATE "users"
SET "buyerPermission" = 'PROCUREMENT_STAFF'
WHERE "buyerPermission" = 'VIEWER';

UPDATE "users"
SET "isActive" = false
WHERE "email" IN ('viewer@iravya.ai', 'viewer@bidmi.local');
