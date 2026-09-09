-- The previous migration dropped "price_revisions_status_respondBy_idx" as drift because the
-- index existed only in SQL and was never declared in schema.prisma. It is declared now, so
-- recreate it here under the Prisma-derived name.
CREATE INDEX IF NOT EXISTS "price_revisions_status_respondBy_idx" ON "price_revisions"("status", "respondBy");
