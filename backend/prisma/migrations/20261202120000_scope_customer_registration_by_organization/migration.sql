-- A login email may be reused across distinct organization-scoped Buyer accounts.
-- Organization slug remains unique and is the account context used by Buyer login.
DROP INDEX IF EXISTS "customer_registrations_email_key";
CREATE INDEX IF NOT EXISTS "customer_registrations_email_idx"
  ON "customer_registrations"("email");
