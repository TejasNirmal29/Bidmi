-- Durable per-provider-step intent log. An existing INTENT or AMBIGUOUS step
-- must be reconciled with provider reads; it is never redispatched blindly.
CREATE TABLE "billing_upgrade_provider_steps" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "step" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "requestFingerprint" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'INTENT_COMMITTED',
  "providerObjectId" TEXT,
  "responseFingerprint" TEXT,
  "responseSnapshot" JSONB,
  "errorCode" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  "confirmedAt" TIMESTAMPTZ(6),
  CONSTRAINT "billing_upgrade_provider_steps_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_upgrade_provider_steps_scope_fkey"
    FOREIGN KEY ("operationId", "organizationId")
    REFERENCES "billing_upgrade_execution_operations"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "billing_upgrade_provider_steps_step_check"
    CHECK ("step" IN ('DIFFERENTIAL_PAYMENT','REPLACEMENT_SUBSCRIPTION','REPLACEMENT_AUTHORIZATION','OLD_SUBSCRIPTION_CANCELLATION')),
  CONSTRAINT "billing_upgrade_provider_steps_status_check"
    CHECK ("status" IN ('INTENT_COMMITTED','CONFIRMED','AMBIGUOUS','FAILED_BEFORE_DISPATCH')),
  CONSTRAINT "billing_upgrade_provider_steps_confirmed_check"
    CHECK (("status" = 'CONFIRMED') = ("confirmedAt" IS NOT NULL)),
  CONSTRAINT "billing_upgrade_provider_steps_response_check"
    CHECK ("status" <> 'CONFIRMED' OR ("responseFingerprint" IS NOT NULL AND "responseSnapshot" IS NOT NULL))
);

CREATE UNIQUE INDEX "billing_upgrade_provider_steps_operation_step_key"
  ON "billing_upgrade_provider_steps"("operationId", "step");
CREATE UNIQUE INDEX "billing_upgrade_provider_steps_org_idempotency_key"
  ON "billing_upgrade_provider_steps"("organizationId", "idempotencyKey");
CREATE INDEX "billing_upgrade_provider_steps_reconcile_idx"
  ON "billing_upgrade_provider_steps"("organizationId", "status", "updatedAt")
  WHERE "status" IN ('INTENT_COMMITTED','AMBIGUOUS');

CREATE FUNCTION "billing_upgrade_provider_step_guard"() RETURNS trigger AS $$
BEGIN
  IF OLD."organizationId" IS DISTINCT FROM NEW."organizationId" OR
     OLD."operationId" IS DISTINCT FROM NEW."operationId" OR
     OLD."step" IS DISTINCT FROM NEW."step" OR
     OLD."idempotencyKey" IS DISTINCT FROM NEW."idempotencyKey" OR
     OLD."requestFingerprint" IS DISTINCT FROM NEW."requestFingerprint" OR
     OLD."createdAt" IS DISTINCT FROM NEW."createdAt" THEN
    RAISE EXCEPTION 'billing upgrade provider intent identity is immutable';
  END IF;
  IF OLD.status = 'CONFIRMED' OR OLD.status = 'FAILED_BEFORE_DISPATCH' THEN
    RAISE EXCEPTION 'terminal provider step cannot be changed';
  END IF;
  IF OLD.status <> NEW.status AND NOT (
    (OLD.status = 'INTENT_COMMITTED' AND NEW.status IN ('CONFIRMED','AMBIGUOUS','FAILED_BEFORE_DISPATCH')) OR
    (OLD.status = 'AMBIGUOUS' AND NEW.status IN ('CONFIRMED','FAILED_BEFORE_DISPATCH'))
  ) THEN
    RAISE EXCEPTION 'invalid billing upgrade provider step transition';
  END IF;
  IF NEW.status = 'CONFIRMED' AND (NEW."confirmedAt" IS NULL OR NEW."responseFingerprint" IS NULL OR NEW."responseSnapshot" IS NULL) THEN
    RAISE EXCEPTION 'confirmed provider step requires evidence';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "billing_upgrade_provider_step_guard_trigger"
  BEFORE UPDATE ON "billing_upgrade_provider_steps"
  FOR EACH ROW EXECUTE FUNCTION "billing_upgrade_provider_step_guard"();

CREATE FUNCTION "billing_upgrade_provider_step_no_delete"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'billing upgrade provider step journal is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "billing_upgrade_provider_step_no_delete_trigger"
  BEFORE DELETE ON "billing_upgrade_provider_steps"
  FOR EACH ROW EXECUTE FUNCTION "billing_upgrade_provider_step_no_delete"();
