-- Forward-only, isolated upgrade quote/credit evidence foundation.
-- This version is permanently non-authoritative and non-chargeable. Enabling
-- financial execution requires a later reviewed migration and policy approval.
BEGIN;

ALTER TABLE "subscription_plan_change_requests"
  ADD CONSTRAINT "subscription_plan_change_requests_id_organizationId_key"
  UNIQUE ("id", "organizationId");

CREATE TABLE "billing_upgrade_quotes" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "planChangeRequestId" TEXT,
  "sourcePlanPriceId" TEXT NOT NULL,
  "destinationPlanPriceId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "requestFingerprint" TEXT NOT NULL,
  "policyVersion" TEXT NOT NULL,
  "catalogVersion" TEXT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "sourcePeriodStart" TIMESTAMPTZ(3) NOT NULL,
  "sourcePeriodEnd" TIMESTAMPTZ(3) NOT NULL,
  "quotedAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "sourcePaidAmountMinor" INTEGER NOT NULL,
  "sourceUnusedValueMinor" INTEGER NOT NULL,
  "destinationPeriodMinor" INTEGER NOT NULL,
  "destinationRemainderMinor" INTEGER NOT NULL,
  "proposedDifferenceMinor" INTEGER NOT NULL,
  "proposedPayableMinor" INTEGER NOT NULL,
  "taxBasis" TEXT NOT NULL DEFAULT 'UNRESOLVED',
  "snapshot" JSONB NOT NULL,
  "authoritative" BOOLEAN NOT NULL DEFAULT FALSE,
  "chargeable" BOOLEAN NOT NULL DEFAULT FALSE,
  "status" TEXT NOT NULL DEFAULT 'DEMONSTRATION',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "billing_upgrade_quotes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_upgrade_quotes_demo_only_check" CHECK (
    "authoritative" = FALSE AND "chargeable" = FALSE AND "status" = 'DEMONSTRATION'
  ),
  CONSTRAINT "billing_upgrade_quotes_amounts_check" CHECK (
    "sourcePaidAmountMinor" >= 0 AND "sourceUnusedValueMinor" >= 0 AND
    "destinationPeriodMinor" > 0 AND "destinationRemainderMinor" >= 0 AND
    "proposedPayableMinor" >= 0 AND
    "proposedPayableMinor" = GREATEST("proposedDifferenceMinor", 0)
  ),
  CONSTRAINT "billing_upgrade_quotes_period_check" CHECK (
    "sourcePeriodEnd" > "sourcePeriodStart" AND "quotedAt" >= "sourcePeriodStart" AND
    "quotedAt" < "sourcePeriodEnd" AND "expiresAt" > "quotedAt"
  )
);

CREATE UNIQUE INDEX "billing_upgrade_quotes_id_org_key"
  ON "billing_upgrade_quotes"("id", "organizationId");
CREATE UNIQUE INDEX "billing_upgrade_quotes_org_idempotency_key"
  ON "billing_upgrade_quotes"("organizationId", "idempotencyKey");
CREATE INDEX "billing_upgrade_quotes_org_subscription_idx"
  ON "billing_upgrade_quotes"("organizationId", "subscriptionId", "createdAt");
CREATE INDEX "billing_upgrade_quotes_status_expiry_idx"
  ON "billing_upgrade_quotes"("status", "expiresAt");

ALTER TABLE "billing_upgrade_quotes"
  ADD CONSTRAINT "billing_upgrade_quotes_org_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "billing_upgrade_quotes_subscription_org_fkey"
    FOREIGN KEY ("subscriptionId", "organizationId") REFERENCES "organization_subscriptions"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "billing_upgrade_quotes_request_org_fkey"
    FOREIGN KEY ("planChangeRequestId", "organizationId") REFERENCES "subscription_plan_change_requests"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "billing_upgrade_quotes_source_price_fkey"
    FOREIGN KEY ("sourcePlanPriceId") REFERENCES "plan_prices"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "billing_upgrade_quotes_destination_price_fkey"
    FOREIGN KEY ("destinationPlanPriceId") REFERENCES "plan_prices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "billing_upgrade_source_attributions" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL,
  "paymentTransactionId" TEXT NOT NULL,
  "eligibleAmountMinor" INTEGER NOT NULL,
  "currency" TEXT NOT NULL,
  "capturedAt" TIMESTAMPTZ(6) NOT NULL,
  "evidenceSource" TEXT NOT NULL,
  "evidenceSnapshot" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "billing_upgrade_source_attributions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_upgrade_attributions_amount_check" CHECK ("eligibleAmountMinor" > 0),
  CONSTRAINT "billing_upgrade_attributions_evidence_check" CHECK (length(btrim("evidenceSource")) > 0)
);
CREATE UNIQUE INDEX "billing_upgrade_attributions_id_org_key"
  ON "billing_upgrade_source_attributions"("id", "organizationId");
CREATE UNIQUE INDEX "billing_upgrade_attributions_quote_payment_key"
  ON "billing_upgrade_source_attributions"("quoteId", "paymentTransactionId");
CREATE UNIQUE INDEX "billing_upgrade_attributions_payment_single_credit_key"
  ON "billing_upgrade_source_attributions"("paymentTransactionId");
CREATE INDEX "billing_upgrade_attributions_org_payment_idx"
  ON "billing_upgrade_source_attributions"("organizationId", "paymentTransactionId");
ALTER TABLE "billing_upgrade_source_attributions"
  ADD CONSTRAINT "billing_upgrade_attributions_org_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "billing_upgrade_attribution_quote_org_fkey"
    FOREIGN KEY ("quoteId", "organizationId") REFERENCES "billing_upgrade_quotes"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "billing_upgrade_attribution_payment_org_fkey"
    FOREIGN KEY ("paymentTransactionId", "organizationId") REFERENCES "payment_transactions"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "billing_upgrade_credit_reservations" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL,
  "sourceAttributionId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "amountMinor" INTEGER NOT NULL,
  "currency" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'RESERVED',
  "reservedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "consumedAt" TIMESTAMPTZ(3),
  "releasedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "billing_upgrade_credit_reservations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_upgrade_credit_reservations_amount_check" CHECK ("amountMinor" > 0),
  CONSTRAINT "billing_upgrade_credit_reservations_status_check" CHECK ("status" IN ('RESERVED', 'CONSUMED', 'RELEASED')),
  CONSTRAINT "billing_upgrade_credit_reservations_time_check" CHECK (
    ("status" <> 'CONSUMED' OR "consumedAt" IS NOT NULL) AND
    ("status" <> 'RELEASED' OR "releasedAt" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "billing_upgrade_reservations_org_idempotency_key"
  ON "billing_upgrade_credit_reservations"("organizationId", "idempotencyKey");
CREATE UNIQUE INDEX "billing_upgrade_reservations_attribution_single_use_idx"
  ON "billing_upgrade_credit_reservations"("sourceAttributionId")
  WHERE "status" IN ('RESERVED', 'CONSUMED');
CREATE INDEX "billing_upgrade_reservations_org_quote_status_idx"
  ON "billing_upgrade_credit_reservations"("organizationId", "quoteId", "status");
ALTER TABLE "billing_upgrade_credit_reservations"
  ADD CONSTRAINT "billing_upgrade_reservations_org_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "billing_upgrade_reservations_quote_org_fkey"
    FOREIGN KEY ("quoteId", "organizationId") REFERENCES "billing_upgrade_quotes"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "billing_upgrade_reservations_attribution_org_fkey"
    FOREIGN KEY ("sourceAttributionId", "organizationId") REFERENCES "billing_upgrade_source_attributions"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "billing_upgrade_guard_credit_reservation_transition"() RETURNS trigger AS $$
BEGIN
  IF OLD."organizationId" IS DISTINCT FROM NEW."organizationId" OR
     OLD."quoteId" IS DISTINCT FROM NEW."quoteId" OR
     OLD."sourceAttributionId" IS DISTINCT FROM NEW."sourceAttributionId" OR
     OLD."idempotencyKey" IS DISTINCT FROM NEW."idempotencyKey" OR
     OLD."amountMinor" IS DISTINCT FROM NEW."amountMinor" OR
     OLD.currency IS DISTINCT FROM NEW.currency OR
     OLD."reservedAt" IS DISTINCT FROM NEW."reservedAt" OR
     OLD."createdAt" IS DISTINCT FROM NEW."createdAt" THEN
    RAISE EXCEPTION 'billing upgrade credit reservation identity and amount are immutable';
  END IF;
  IF OLD.status <> 'RESERVED' OR NEW.status NOT IN ('CONSUMED', 'RELEASED') THEN
    RAISE EXCEPTION 'invalid billing upgrade credit reservation transition';
  END IF;
  IF NEW.status = 'CONSUMED' AND (NEW."consumedAt" IS NULL OR NEW."releasedAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'invalid consumed credit reservation timestamps';
  END IF;
  IF NEW.status = 'RELEASED' AND (NEW."releasedAt" IS NULL OR NEW."consumedAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'invalid released credit reservation timestamps';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "billing_upgrade_credit_reservation_transition_guard"
  BEFORE UPDATE ON "billing_upgrade_credit_reservations"
  FOR EACH ROW EXECUTE FUNCTION "billing_upgrade_guard_credit_reservation_transition"();

CREATE TABLE "billing_upgrade_audit_events" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "quoteId" TEXT,
  "eventType" TEXT NOT NULL,
  "actorUserId" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "details" JSONB NOT NULL,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "billing_upgrade_audit_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_upgrade_audit_event_type_check" CHECK (length(btrim("eventType")) > 0)
);
CREATE UNIQUE INDEX "billing_upgrade_audit_idempotency_key"
  ON "billing_upgrade_audit_events"("idempotencyKey");
CREATE INDEX "billing_upgrade_audit_org_time_idx"
  ON "billing_upgrade_audit_events"("organizationId", "occurredAt");
CREATE INDEX "billing_upgrade_audit_quote_time_idx"
  ON "billing_upgrade_audit_events"("quoteId", "occurredAt");
ALTER TABLE "billing_upgrade_audit_events"
  ADD CONSTRAINT "billing_upgrade_audit_org_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "billing_upgrade_audit_quote_org_fkey"
    FOREIGN KEY ("quoteId", "organizationId") REFERENCES "billing_upgrade_quotes"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Quotes, source evidence and audit history are immutable. Reservation state is
-- mutable through conditional transitions so a failed operation can release.
CREATE FUNCTION "billing_upgrade_reject_immutable_mutation"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'billing upgrade evidence is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "billing_upgrade_quotes_immutable"
  BEFORE UPDATE OR DELETE ON "billing_upgrade_quotes"
  FOR EACH ROW EXECUTE FUNCTION "billing_upgrade_reject_immutable_mutation"();
CREATE TRIGGER "billing_upgrade_attributions_immutable"
  BEFORE UPDATE OR DELETE ON "billing_upgrade_source_attributions"
  FOR EACH ROW EXECUTE FUNCTION "billing_upgrade_reject_immutable_mutation"();
CREATE TRIGGER "billing_upgrade_audit_immutable"
  BEFORE UPDATE OR DELETE ON "billing_upgrade_audit_events"
  FOR EACH ROW EXECUTE FUNCTION "billing_upgrade_reject_immutable_mutation"();

COMMIT;
