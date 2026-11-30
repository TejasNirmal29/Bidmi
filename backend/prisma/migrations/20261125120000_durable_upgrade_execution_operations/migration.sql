-- Forward-only execution journal. This does not grant execution authority:
-- all new operations start PREPARATION_ONLY and provider/payment gates remain off.
ALTER TABLE "payment_transactions"
  ADD COLUMN "providerCapturedAt" TIMESTAMPTZ(6);

CREATE TABLE "billing_upgrade_execution_operations" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "quoteId" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "operationFingerprint" TEXT NOT NULL,
  "workflow" TEXT NOT NULL DEFAULT 'REPLACEMENT',
  "status" TEXT NOT NULL DEFAULT 'PREPARATION_ONLY',
  "sourceProviderSubscriptionId" TEXT NOT NULL,
  "replacementProviderSubscriptionId" TEXT,
  "sourcePlanId" TEXT NOT NULL,
  "destinationPlanId" TEXT NOT NULL,
  "paymentMethod" TEXT NOT NULL DEFAULT 'UNKNOWN',
  "sourceAttributionId" TEXT,
  "creditReservationId" TEXT,
  "consentVersion" TEXT NOT NULL,
  "consentFingerprint" TEXT NOT NULL,
  "consentSnapshot" JSONB NOT NULL,
  "policyVersion" TEXT NOT NULL,
  "amountMinor" INTEGER,
  "currency" TEXT,
  "differentialOrderId" TEXT,
  "differentialPaymentId" TEXT,
  "replacementIdempotencyKey" TEXT,
  "oldCancellationOperationId" TEXT,
  "leaseToken" TEXT,
  "leaseExpiresAt" TIMESTAMPTZ(6),
  "fencingGeneration" BIGINT NOT NULL DEFAULT 0,
  "stateVersion" INTEGER NOT NULL DEFAULT 0,
  "mutationDispatchedAt" TIMESTAMPTZ(6),
  "replacementAuthorizedAt" TIMESTAMPTZ(6),
  "oldCancellationConfirmedAt" TIMESTAMPTZ(6),
  "invoiceState" TEXT NOT NULL DEFAULT 'NOT_REQUESTED',
  "invoiceId" TEXT,
  "entitlementActivatedAt" TIMESTAMPTZ(6),
  "nextRetryAt" TIMESTAMPTZ(6),
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "lastErrorCode" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMPTZ(6),
  CONSTRAINT "billing_upgrade_execution_operations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_upgrade_execution_operation_scope_key" UNIQUE ("id", "organizationId"),
  CONSTRAINT "billing_upgrade_execution_operation_idempotency_key" UNIQUE ("organizationId", "idempotencyKey"),
  CONSTRAINT "billing_upgrade_execution_operation_workflow_check" CHECK ("workflow" IN ('REPLACEMENT','IN_PLACE_INTERNATIONAL_CARD')),
  CONSTRAINT "billing_upgrade_execution_operation_status_check" CHECK ("status" IN ('PREPARATION_ONLY','PREPARED','DIFFERENTIAL_PENDING','DIFFERENTIAL_VERIFIED','REPLACEMENT_CREATE_PENDING','REPLACEMENT_AUTH_PENDING','REPLACEMENT_ACTIVE','OLD_CANCEL_PENDING','COMPLETED','RECONCILIATION_REQUIRED','FAILED','WITHDRAWN')),
  CONSTRAINT "billing_upgrade_execution_operation_invoice_check" CHECK ("invoiceState" IN ('NOT_REQUESTED','PENDING','ISSUED','FAILED')),
  CONSTRAINT "billing_upgrade_execution_operation_amount_check" CHECK ("amountMinor" IS NULL OR "amountMinor" >= 0),
  CONSTRAINT "billing_upgrade_execution_operation_version_check" CHECK ("fencingGeneration" >= 0 AND "stateVersion" >= 0 AND "attemptCount" >= 0),
  CONSTRAINT "billing_upgrade_execution_operation_lease_check" CHECK (("leaseToken" IS NULL) = ("leaseExpiresAt" IS NULL)),
  CONSTRAINT "billing_upgrade_execution_operation_payment_check" CHECK (("differentialPaymentId" IS NULL) OR ("differentialOrderId" IS NOT NULL)),
  CONSTRAINT "billing_upgrade_execution_operation_consent_check" CHECK (length(btrim("consentVersion")) > 0 AND length(btrim("consentFingerprint")) > 0),
  CONSTRAINT "billing_upgrade_execution_operation_prep_only_check" CHECK ("status" <> 'PREPARATION_ONLY' OR ("amountMinor" IS NULL AND "currency" IS NULL AND "differentialOrderId" IS NULL AND "differentialPaymentId" IS NULL AND "replacementProviderSubscriptionId" IS NULL AND "invoiceState" = 'NOT_REQUESTED' AND "entitlementActivatedAt" IS NULL))
);

CREATE UNIQUE INDEX "billing_upgrade_execution_provider_replacement_unique"
  ON "billing_upgrade_execution_operations" ("replacementProviderSubscriptionId") WHERE "replacementProviderSubscriptionId" IS NOT NULL;
CREATE UNIQUE INDEX "billing_upgrade_execution_diff_order_unique"
  ON "billing_upgrade_execution_operations" ("differentialOrderId") WHERE "differentialOrderId" IS NOT NULL;
CREATE UNIQUE INDEX "billing_upgrade_execution_diff_payment_unique"
  ON "billing_upgrade_execution_operations" ("differentialPaymentId") WHERE "differentialPaymentId" IS NOT NULL;
CREATE UNIQUE INDEX "billing_upgrade_execution_invoice_unique"
  ON "billing_upgrade_execution_operations" ("invoiceId") WHERE "invoiceId" IS NOT NULL;
CREATE INDEX "billing_upgrade_execution_recovery_idx"
  ON "billing_upgrade_execution_operations" ("status", "nextRetryAt", "leaseExpiresAt")
  WHERE "status" IN ('DIFFERENTIAL_PENDING','DIFFERENTIAL_VERIFIED','REPLACEMENT_CREATE_PENDING','REPLACEMENT_AUTH_PENDING','REPLACEMENT_ACTIVE','OLD_CANCEL_PENDING','RECONCILIATION_REQUIRED');
CREATE INDEX "billing_upgrade_execution_org_subscription_idx"
  ON "billing_upgrade_execution_operations" ("organizationId", "subscriptionId", "createdAt");

ALTER TABLE "billing_upgrade_execution_operations"
  ADD CONSTRAINT "billing_upgrade_execution_operation_org_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "billing_upgrade_execution_operation_subscription_org_fkey"
    FOREIGN KEY ("subscriptionId", "organizationId") REFERENCES "organization_subscriptions"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "billing_upgrade_execution_operation_quote_org_fkey"
    FOREIGN KEY ("quoteId", "organizationId") REFERENCES "billing_upgrade_quotes"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "billing_upgrade_execution_operation_attribution_org_fkey"
    FOREIGN KEY ("sourceAttributionId", "organizationId") REFERENCES "billing_upgrade_source_attributions"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "billing_upgrade_execution_operation_credit_fkey"
    FOREIGN KEY ("creditReservationId") REFERENCES "billing_upgrade_credit_reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "billing_upgrade_execution_operation_guard"() RETURNS trigger AS $$
BEGIN
  IF OLD."organizationId" IS DISTINCT FROM NEW."organizationId" OR
     OLD."subscriptionId" IS DISTINCT FROM NEW."subscriptionId" OR
     OLD."quoteId" IS DISTINCT FROM NEW."quoteId" OR
     OLD."idempotencyKey" IS DISTINCT FROM NEW."idempotencyKey" OR
     OLD."operationFingerprint" IS DISTINCT FROM NEW."operationFingerprint" OR
     OLD."sourceProviderSubscriptionId" IS DISTINCT FROM NEW."sourceProviderSubscriptionId" OR
     OLD."sourcePlanId" IS DISTINCT FROM NEW."sourcePlanId" OR
     OLD."destinationPlanId" IS DISTINCT FROM NEW."destinationPlanId" OR
     OLD."consentVersion" IS DISTINCT FROM NEW."consentVersion" OR
     OLD."consentFingerprint" IS DISTINCT FROM NEW."consentFingerprint" OR
     OLD."consentSnapshot" IS DISTINCT FROM NEW."consentSnapshot" OR
     OLD."policyVersion" IS DISTINCT FROM NEW."policyVersion" THEN
    RAISE EXCEPTION 'billing upgrade operation consent and identity are immutable';
  END IF;
  IF OLD."mutationDispatchedAt" IS NOT NULL AND OLD."mutationDispatchedAt" IS DISTINCT FROM NEW."mutationDispatchedAt" THEN
    RAISE EXCEPTION 'billing upgrade mutation dispatch marker is immutable';
  END IF;
  IF NEW."fencingGeneration" < OLD."fencingGeneration" THEN
    RAISE EXCEPTION 'billing upgrade fencing generation cannot decrease';
  END IF;
  IF OLD.status <> NEW.status AND NOT (
    (OLD.status='PREPARATION_ONLY' AND NEW.status IN ('PREPARED','WITHDRAWN')) OR
    (OLD.status='PREPARED' AND NEW.status IN ('DIFFERENTIAL_PENDING','REPLACEMENT_CREATE_PENDING','WITHDRAWN','FAILED')) OR
    (OLD.status='DIFFERENTIAL_PENDING' AND NEW.status IN ('DIFFERENTIAL_VERIFIED','RECONCILIATION_REQUIRED','FAILED','WITHDRAWN')) OR
    (OLD.status='DIFFERENTIAL_VERIFIED' AND NEW.status IN ('REPLACEMENT_CREATE_PENDING','FAILED','WITHDRAWN')) OR
    (OLD.status='REPLACEMENT_CREATE_PENDING' AND NEW.status IN ('REPLACEMENT_AUTH_PENDING','RECONCILIATION_REQUIRED','FAILED')) OR
    (OLD.status='REPLACEMENT_AUTH_PENDING' AND NEW.status IN ('REPLACEMENT_ACTIVE','RECONCILIATION_REQUIRED','FAILED')) OR
    (OLD.status='REPLACEMENT_ACTIVE' AND NEW.status IN ('OLD_CANCEL_PENDING','RECONCILIATION_REQUIRED')) OR
    (OLD.status='OLD_CANCEL_PENDING' AND NEW.status IN ('COMPLETED','RECONCILIATION_REQUIRED')) OR
    (OLD.status='RECONCILIATION_REQUIRED' AND NEW.status IN ('DIFFERENTIAL_VERIFIED','REPLACEMENT_AUTH_PENDING','REPLACEMENT_ACTIVE','OLD_CANCEL_PENDING','COMPLETED','FAILED'))
  ) THEN
    RAISE EXCEPTION 'invalid billing upgrade operation state transition';
  END IF;
  IF OLD."leaseToken" IS NOT NULL AND NEW."leaseToken" IS NOT NULL AND OLD."leaseToken" IS DISTINCT FROM NEW."leaseToken" AND NEW."fencingGeneration" <= OLD."fencingGeneration" THEN
    RAISE EXCEPTION 'lease takeover requires a higher fencing generation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "billing_upgrade_execution_operation_guard_trigger"
  BEFORE UPDATE ON "billing_upgrade_execution_operations"
  FOR EACH ROW EXECUTE FUNCTION "billing_upgrade_execution_operation_guard"();

CREATE FUNCTION "billing_upgrade_execution_operation_no_delete"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'billing upgrade operation journal is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "billing_upgrade_execution_operation_no_delete_trigger"
  BEFORE DELETE ON "billing_upgrade_execution_operations"
  FOR EACH ROW EXECUTE FUNCTION "billing_upgrade_execution_operation_no_delete"();
