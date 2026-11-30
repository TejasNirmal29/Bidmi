-- Phase 3: Explicit conversion of BillingInvoice timestamps to timestamptz(3).
-- Historical timestamps were written using JavaScript Date objects (UTC wall-clock ISO strings).
-- We convert them using AT TIME ZONE 'UTC' so historical UTC instants are strictly preserved
-- and future reads/writes are timezone-aware and unambiguous.

ALTER TABLE "billing_invoices"
  ALTER COLUMN "issuedAt" TYPE TIMESTAMPTZ(3)
    USING "issuedAt" AT TIME ZONE 'UTC',
  ALTER COLUMN "createdAt" TYPE TIMESTAMPTZ(3)
    USING "createdAt" AT TIME ZONE 'UTC',
  ALTER COLUMN "issuanceLeaseExpiresAt" TYPE TIMESTAMPTZ(3)
    USING "issuanceLeaseExpiresAt" AT TIME ZONE 'UTC';
