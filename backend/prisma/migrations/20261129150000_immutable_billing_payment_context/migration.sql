CREATE TABLE billing_payment_contexts (
  "paymentId" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('PURCHASE','RENEWAL','UPGRADE','UNKNOWN')),
  "executionClass" TEXT NOT NULL,
  "providerPaymentId" TEXT NOT NULL,
  "providerSubscriptionId" TEXT,
  "providerOrderId" TEXT,
  "providerPlanId" TEXT,
  "planPriceId" TEXT,
  "servicePeriodStart" TIMESTAMPTZ(6),
  "servicePeriodEnd" TIMESTAMPTZ(6),
  snapshot JSONB NOT NULL,
  "snapshotFingerprint" TEXT NOT NULL,
  source TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT billing_payment_contexts_payment_org_fkey
    FOREIGN KEY ("paymentId", "organizationId")
    REFERENCES payment_transactions(id, "organizationId") ON DELETE RESTRICT,
  CONSTRAINT billing_payment_contexts_period_check
    CHECK ("servicePeriodStart" IS NULL OR "servicePeriodEnd" IS NULL OR "servicePeriodStart" < "servicePeriodEnd"),
  CONSTRAINT billing_payment_contexts_payment_org_unique UNIQUE ("paymentId", "organizationId")
);

CREATE INDEX billing_payment_contexts_org_provider_sub_idx
  ON billing_payment_contexts("organizationId", "providerSubscriptionId", "createdAt");

CREATE FUNCTION prevent_billing_payment_context_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'billing payment context snapshots are append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER billing_payment_contexts_immutable
  BEFORE UPDATE OR DELETE ON billing_payment_contexts
  FOR EACH ROW EXECUTE FUNCTION prevent_billing_payment_context_mutation();

-- Backfill only from persisted provider facts and immutable plan-price versions.
-- Legacy snapshots explicitly retain unknown execution mode and unverified historical customer profile;
-- invoice issuance will fail closed until a separate evidence-backed reconciliation is approved.
WITH upgrade_payment AS (
  SELECT sp."providerPaymentId", sp."organizationId", op.id AS "operationId", op."orderId",
    q."sourcePlanPriceId", q."destinationPlanPriceId", q."sourceCreditMinor", q."payableMinor",
    q."periodStart", q."periodEnd", q."currency", sp."amountMinor", op."executionClass"
  FROM billing_upgrade_synthetic_payments sp
  JOIN billing_upgrade_synthetic_operations op ON op.id=sp."operationId" AND op."organizationId"=sp."organizationId"
  JOIN billing_upgrade_synthetic_quotes q ON q.id=sp."quoteId" AND q."organizationId"=sp."organizationId"
), payment_facts AS (
  SELECT pt.id,pt."organizationId",pt."subscriptionId",pt."razorpayPaymentId",pt."amountMinor",pt.currency,
    pt."providerCapturedAt",pt."providerPayload",o.name AS "organizationName",o."companyName",o."companyAddress",
    o."companyCity",o."companyState",o."companyPincode",o."companyGstNumber",
    COALESCE(up."executionClass",pt."providerPayload"->>'executionClass',
      CASE WHEN pt."providerPayload"->>'syntheticOnly'='true' THEN 'SYNTHETIC_ONLY' ELSE 'LEGACY_UNCLASSIFIED' END) AS "executionClass",
    CASE WHEN up."operationId" IS NOT NULL OR pt."providerPayload" ? 'operationId' THEN 'UPGRADE'
      WHEN NOT EXISTS (SELECT 1 FROM payment_transactions prior
        WHERE prior."organizationId"=pt."organizationId" AND prior.status='SUCCEEDED'
          AND prior."providerCapturedAt" < pt."providerCapturedAt"
          AND prior."providerPayload"->>'subscription_id'=pt."providerPayload"->>'subscription_id') THEN 'PURCHASE'
      ELSE 'RENEWAL' END AS purpose,
    COALESCE(up."providerPaymentId",pt."providerPayload"->>'id',pt."razorpayPaymentId") AS "providerPaymentId",
    pt."providerPayload"->>'subscription_id' AS "providerSubscriptionId",
    COALESCE(pt."providerPayload"->>'order_id',up."orderId",pco."providerOrderId") AS "providerOrderId",
    COALESCE(up."destinationPlanPriceId", matched_price.id) AS "planPriceId",
    COALESCE(up."destinationPlanPriceId", matched_price.id) AS "contextPlanPriceId",
    COALESCE(up."periodStart", NULLIF(pt."providerPayload"->>'subscription_current_start','')::timestamptz,
      matching_history.period_start, CASE WHEN s."currentPeriodStart"<=pt."providerCapturedAt" AND s."currentPeriodEnd">pt."providerCapturedAt" THEN s."currentPeriodStart" END) AS "servicePeriodStart",
    COALESCE(up."periodEnd", NULLIF(pt."providerPayload"->>'subscription_current_end','')::timestamptz,
      matching_history.period_end, CASE WHEN s."currentPeriodStart"<=pt."providerCapturedAt" AND s."currentPeriodEnd">pt."providerCapturedAt" THEN s."currentPeriodEnd" END) AS "servicePeriodEnd",
    up."operationId",up."sourcePlanPriceId",up."destinationPlanPriceId",up."sourceCreditMinor",up."payableMinor",
    (SELECT jsonb_agg(jsonb_build_object('approvalRef',policy."approvalRef",'classification',policy.classification,
      'placeOfSupplyCode',policy."placeOfSupplyCode",'treatment',policy.treatment,'effectiveFrom',policy."effectiveFrom",'effectiveUntil',policy."effectiveUntil"))
      FROM billing_tax_jurisdiction_policies policy
      WHERE policy."organizationId"=pt."organizationId" AND policy."isApproved"=true
        AND policy."effectiveFrom"<=pt."providerCapturedAt"
        AND (policy."effectiveUntil" IS NULL OR policy."effectiveUntil">pt."providerCapturedAt")) AS "taxContext"
  FROM payment_transactions pt
  JOIN organizations o ON o.id=pt."organizationId"
  JOIN organization_subscriptions s ON s.id=pt."subscriptionId" AND s."organizationId"=pt."organizationId"
  LEFT JOIN upgrade_payment up ON up."providerPaymentId"=pt."razorpayPaymentId" AND up."organizationId"=pt."organizationId"
  LEFT JOIN LATERAL (
    SELECT pp.id FROM plan_prices pp
    WHERE pp."razorpayPlanId"=pt."providerPayload"->>'subscription_plan_id'
      AND pp."amountMinor"=pt."amountMinor" AND pp.currency=pt.currency
    ORDER BY pp.id LIMIT 1
  ) matched_price ON true
  LEFT JOIN LATERAL (
    SELECT request."providerOrderId" FROM plan_change_payment_operations request
    WHERE request."organizationId"=pt."organizationId" AND request."paymentId"=pt."razorpayPaymentId"
    LIMIT 1
  ) pco ON true
  LEFT JOIN LATERAL (
    SELECT (history.metadata->>'currentPeriodStart')::timestamptz AS period_start,
      (history.metadata->>'currentPeriodEnd')::timestamptz AS period_end
    FROM billing_audit_logs audit
    JOIN subscription_history history ON history."subscriptionId"=pt."subscriptionId"
      AND history.metadata->>'providerEventId'=audit.details->>'providerEventId'
    WHERE audit."organizationId"=pt."organizationId" AND audit."entityType"='PaymentTransaction'
      AND audit."entityId"=pt."razorpayPaymentId" AND audit.details ? 'providerEventId'
      AND history.metadata ? 'currentPeriodStart' AND history.metadata ? 'currentPeriodEnd'
    ORDER BY history."occurredAt" DESC LIMIT 1
  ) matching_history ON true
  WHERE pt.status='SUCCEEDED' AND pt."razorpayPaymentId" IS NOT NULL AND pt."providerCapturedAt" IS NOT NULL
), snapshots AS (
  SELECT facts.*,
    jsonb_build_object(
      'schemaVersion',1,'organization',jsonb_build_object('id',facts."organizationId",'name',facts."organizationName",
        'legalName',facts."companyName",'address',facts."companyAddress",'city',facts."companyCity",'state',facts."companyState",
        'postalCode',facts."companyPincode",'gstin',facts."companyGstNumber",'historicalProfileVerified',false),
      'payment',jsonb_build_object('id',facts.id,'providerPaymentId',facts."providerPaymentId",'providerOrderId',facts."providerOrderId",
        'purpose',facts.purpose,'capturedAmountMinor',facts."amountMinor",'currency',facts.currency,'capturedAt',facts."providerCapturedAt"),
      'subscription',jsonb_build_object('localId',facts."subscriptionId",'providerSubscriptionId',facts."providerSubscriptionId",
        'providerPlanId',COALESCE(facts."providerPayload"->>'subscription_plan_id',destination_price."razorpayPlanId"),
        'planPriceId',facts."planPriceId",'planCode',plan.code,'planName',plan.name,'billingInterval',destination_price.interval,
        'priceVersion',destination_price.version,'priceAmountMinor',destination_price."amountMinor",'priceCurrency',destination_price.currency,
        'priceApproved',destination_price."isApproved",'servicePeriodStart',facts."servicePeriodStart",'servicePeriodEnd',facts."servicePeriodEnd"),
      'taxContext',CASE WHEN jsonb_array_length(COALESCE(facts."taxContext",'[]'::jsonb))=1 THEN facts."taxContext"->0 ELSE NULL END,
      'upgrade',CASE WHEN facts."operationId" IS NULL THEN NULL ELSE jsonb_build_object('operationId',facts."operationId",
        'sourcePlanPriceId',facts."sourcePlanPriceId",'destinationPlanPriceId',facts."destinationPlanPriceId",
        'reservedCreditMinor',facts."sourceCreditMinor",'differentialMinor',facts."payableMinor") END,
      'executionClass',facts."executionClass",'source','LEGACY_BACKFILL',
      'missingFacts',array_remove(ARRAY[
        CASE WHEN facts."providerSubscriptionId" IS NULL THEN 'PROVIDER_SUBSCRIPTION_ID' END,
        CASE WHEN facts."planPriceId" IS NULL THEN 'HISTORICAL_PLAN_PRICE' END,
        CASE WHEN facts."servicePeriodStart" IS NULL OR facts."servicePeriodEnd" IS NULL THEN 'SERVICE_PERIOD' END,
        CASE WHEN jsonb_array_length(COALESCE(facts."taxContext",'[]'::jsonb))<>1 THEN 'APPROVED_TAX_CONTEXT' END,
        'HISTORICAL_CUSTOMER_PROFILE','EXECUTION_MODE_AT_CAPTURE'
      ],NULL)
    ) AS snapshot
  FROM payment_facts facts
  LEFT JOIN plan_prices destination_price ON destination_price.id=facts."planPriceId"
  LEFT JOIN plans plan ON plan.id=destination_price."planId"
)
INSERT INTO billing_payment_contexts ("paymentId","organizationId",purpose,"executionClass","providerPaymentId",
  "providerSubscriptionId","providerOrderId","providerPlanId","planPriceId","servicePeriodStart","servicePeriodEnd",
  snapshot,"snapshotFingerprint",source,"createdAt")
SELECT id,"organizationId",purpose,"executionClass","providerPaymentId","providerSubscriptionId","providerOrderId",
  snapshot->'subscription'->>'providerPlanId',"planPriceId","servicePeriodStart","servicePeriodEnd",snapshot,
  'sha256:'||encode(digest(snapshot::text,'sha256'),'hex'),'LEGACY_BACKFILL',clock_timestamp()
FROM snapshots
ON CONFLICT ("paymentId") DO NOTHING;
