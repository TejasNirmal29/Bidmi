CREATE UNIQUE INDEX "payment_transactions_id_organizationId_key"
  ON "payment_transactions"(id,"organizationId");

CREATE TABLE "billing_invoice_reconciliation_jobs" (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL UNIQUE,
  application TEXT NOT NULL DEFAULT 'BIDMI_CORE' CHECK (application='BIDMI_CORE'),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PROCESSING','RETRY','POLICY_BLOCKED','ISSUED')),
  "attemptCount" INTEGER NOT NULL DEFAULT 0 CHECK ("attemptCount">=0),
  "leaseToken" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "nextAttemptAt" TIMESTAMP(3),
  "lastErrorCode" TEXT,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "billing_invoice_reconciliation_jobs_org_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "billing_invoice_reconciliation_jobs_payment_org_fkey"
    FOREIGN KEY ("paymentId","organizationId") REFERENCES "payment_transactions"(id,"organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "billing_invoice_reconciliation_jobs_retry_idx"
  ON "billing_invoice_reconciliation_jobs"(status,"nextAttemptAt","leaseExpiresAt","createdAt");
CREATE UNIQUE INDEX "billing_invoice_reconciliation_jobs_paymentId_organizationId_key"
  ON "billing_invoice_reconciliation_jobs"("paymentId","organizationId");

CREATE TABLE "billing_invoice_number_series" (
  id TEXT PRIMARY KEY,
  "approvalRef" TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  "numberFormat" TEXT NOT NULL,
  "nextValue" BIGINT NOT NULL DEFAULT 1 CHECK ("nextValue">0),
  "isApproved" BOOLEAN NOT NULL DEFAULT FALSE,
  "effectiveFrom" TIMESTAMP(3),
  "effectiveUntil" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "billing_tax_jurisdiction_policies" (
  id TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "approvalRef" TEXT NOT NULL,
  classification TEXT NOT NULL,
  "placeOfSupplyCode" TEXT NOT NULL,
  treatment TEXT NOT NULL CHECK (treatment IN ('IGST','CGST_SGST')),
  "isApproved" BOOLEAN NOT NULL DEFAULT FALSE,
  "effectiveFrom" TIMESTAMP(3),
  "effectiveUntil" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "billing_tax_jurisdiction_policies_org_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "billing_tax_jurisdiction_policies_org_active_idx"
  ON "billing_tax_jurisdiction_policies"("organizationId","isApproved","effectiveFrom","effectiveUntil");
