-- Sync denormalized audit_logs.entityId after cuid→uuid remapping.
-- BidRanking audits intentionally store rfqId in entityId; RFQ PK remaps did not update those rows.
-- Legacy PlatformConfig rows used entityId = '1'; point them at the org when known.

UPDATE audit_logs
SET "entityId" = "rfqId"
WHERE "entityType" = 'BidRanking'
  AND "rfqId" IS NOT NULL
  AND "entityId" IS DISTINCT FROM "rfqId";

UPDATE audit_logs
SET "entityType" = 'Organization',
    "entityId" = "organizationId"
WHERE "entityType" = 'PlatformConfig'
  AND "organizationId" IS NOT NULL;

-- Clarification module was removed; keep historical rows but normalize entityType label.
UPDATE audit_logs
SET "entityType" = 'Clarification(legacy)'
WHERE "entityType" = 'Clarification';
