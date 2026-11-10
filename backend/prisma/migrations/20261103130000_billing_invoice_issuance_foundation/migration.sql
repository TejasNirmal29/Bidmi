ALTER TABLE "billing_invoices"
  ADD COLUMN "documentStorageKey" TEXT,
  ADD COLUMN "documentSha256" TEXT,
  ADD COLUMN "issuanceLeaseToken" TEXT,
  ADD COLUMN "issuanceLeaseExpiresAt" TIMESTAMP(3),
  ADD COLUMN "issuanceAttemptCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "issuanceErrorCode" TEXT;

ALTER TABLE "billing_invoices"
  ADD CONSTRAINT "billing_invoices_document_hash_check"
    CHECK ("documentSha256" IS NULL OR "documentSha256" ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT "billing_invoices_issuance_attempts_check"
    CHECK ("issuanceAttemptCount" >= 0),
  ADD CONSTRAINT "billing_invoices_issued_document_check"
    CHECK ("status" NOT IN ('ISSUED','PAID') OR ("invoiceNumber" IS NOT NULL AND "issuedAt" IS NOT NULL AND "documentStorageKey" IS NOT NULL AND "documentSha256" IS NOT NULL)) NOT VALID;

CREATE INDEX "billing_invoices_status_issuanceLeaseExpiresAt_idx"
  ON "billing_invoices"("status","issuanceLeaseExpiresAt");

CREATE FUNCTION prevent_billing_invoice_snapshot_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW."organizationId",NEW."subscriptionId",NEW."paymentId",NEW."invoiceNumber",NEW.currency,
      NEW."subtotalMinor",NEW."taxMinor",NEW."totalMinor",NEW."taxBreakdown",NEW."billingSnapshot")
    IS DISTINCT FROM
     ROW(OLD."organizationId",OLD."subscriptionId",OLD."paymentId",OLD."invoiceNumber",OLD.currency,
      OLD."subtotalMinor",OLD."taxMinor",OLD."totalMinor",OLD."taxBreakdown",OLD."billingSnapshot") THEN
    RAISE EXCEPTION 'Billing invoice monetary and tax snapshots are immutable'
      USING ERRCODE = '23514', CONSTRAINT = 'billing_invoices_snapshot_immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER billing_invoices_snapshot_immutable
  BEFORE UPDATE ON "billing_invoices"
  FOR EACH ROW EXECUTE FUNCTION prevent_billing_invoice_snapshot_mutation();
