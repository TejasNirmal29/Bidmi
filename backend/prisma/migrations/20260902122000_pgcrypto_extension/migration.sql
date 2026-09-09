-- Follow-up to 20260827140000_cuid_to_uuid (do not rewrite that migration).
-- gen_random_uuid() lives in pgcrypto on older Postgres; this is a no-op if
-- the extension is already present and if primary keys are already UUID.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
