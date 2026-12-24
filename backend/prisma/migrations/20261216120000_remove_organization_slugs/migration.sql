-- Link consumed registrations before removing portal identifiers.
BEGIN;
ALTER TABLE "customer_registrations" ADD COLUMN "organizationId" TEXT;
CREATE TEMP TABLE registration_org_candidates ON COMMIT DROP AS
SELECT r.id AS registration_id, o.id AS organization_id
FROM "customer_registrations" r JOIN "organizations" o
ON o.slug = r."organizationSlug" OR
   o.slug = r."organizationSlug" || '-deleted-' || left(replace(o.id, '-', ''), 8)
WHERE r."consumedAt" IS NOT NULL;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "customer_registrations" r
    LEFT JOIN registration_org_candidates c ON c.registration_id = r.id
    WHERE r."consumedAt" IS NOT NULL
    GROUP BY r.id HAVING count(c.organization_id) <> 1
  ) THEN
    RAISE EXCEPTION 'Consumed registration links are missing or ambiguous; reconcile before migration';
  END IF;
END $$;
UPDATE "customer_registrations" r SET "organizationId" = c.organization_id
FROM registration_org_candidates c WHERE r.id = c.registration_id;
CREATE UNIQUE INDEX "customer_registrations_organizationId_key" ON "customer_registrations"("organizationId");
ALTER TABLE "customer_registrations" ADD CONSTRAINT "customer_registrations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
DROP INDEX IF EXISTS "customer_registrations_organizationSlug_key";
DROP INDEX IF EXISTS "organizations_slug_key";
ALTER TABLE "customer_registrations" DROP COLUMN "organizationSlug";
ALTER TABLE "organizations" DROP COLUMN "slug";
COMMIT;
