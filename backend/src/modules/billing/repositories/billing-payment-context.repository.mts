import { createHash } from "node:crypto";
import type { PoolClient } from "pg";

export type BillingPaymentPurpose = "PURCHASE" | "RENEWAL" | "UPGRADE";
export type BillingPaymentExecutionClass = "RAZORPAY_LIVE" | "RAZORPAY_TEST_MODE" | "RAZORPAY_ADAPTER_MOCK" | "SYNTHETIC_ONLY" | "UNKNOWN";

export interface ImmutableBillingPaymentContextInput {
  paymentId: string;
  organizationId: string;
  purpose: BillingPaymentPurpose;
  executionClass: BillingPaymentExecutionClass;
  providerPaymentId: string;
  providerSubscriptionId: string | null;
  providerPlanId: string | null;
  providerOrderId?: string | null;
  planPriceId?: string | null;
  servicePeriodStart?: Date | null;
  servicePeriodEnd?: Date | null;
  source: string;
  upgrade?: {
    operationId: string;
    sourcePlanPriceId: string;
    destinationPlanPriceId: string;
    sourcePaymentId?: string | null;
    reservedCreditMinor: number;
    differentialMinor: number;
    creditReservationId?: string | null;
  };
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function contextExecutionClass(): BillingPaymentExecutionClass {
  if (process.env.BILLING_MODE === "live") return "RAZORPAY_LIVE";
  if (process.env.BILLING_MODE === "test") return "RAZORPAY_TEST_MODE";
  if (process.env.BILLING_MODE === "mock") return "RAZORPAY_ADAPTER_MOCK";
  return "UNKNOWN";
}

export { contextExecutionClass };

export async function inferSubscriptionPaymentPurpose(client: Pick<PoolClient, "query">, input: {
  organizationId: string; providerSubscriptionId: string; capturedAt: Date; excludePaymentId: string;
}): Promise<"PURCHASE" | "RENEWAL"> {
  const prior = await client.query(`SELECT 1 FROM payment_transactions
    WHERE "organizationId"=$1 AND "razorpayPaymentId"<>$4 AND status='SUCCEEDED' AND "providerCapturedAt"<=$3
      AND "providerPayload"->>'subscription_id'=$2 LIMIT 1`,
  [input.organizationId,input.providerSubscriptionId,input.capturedAt,input.excludePaymentId]);
  return prior.rowCount ? "RENEWAL" : "PURCHASE";
}

/** Persist the immutable, payment-time billing facts without changing providerPayload. */
export async function persistImmutableBillingPaymentContext(client: Pick<PoolClient, "query">, input: ImmutableBillingPaymentContextInput): Promise<void> {
  const existing = await client.query<{ snapshot: Record<string, any>; providerPaymentId: string; providerSubscriptionId: string | null }>(`
    SELECT snapshot,"providerPaymentId","providerSubscriptionId" FROM billing_payment_contexts
    WHERE "paymentId"=$1 AND "organizationId"=$2
  `, [input.paymentId, input.organizationId]);
  if (existing.rowCount) {
    if (existing.rows[0]!.providerPaymentId !== input.providerPaymentId ||
      existing.rows[0]!.providerSubscriptionId !== input.providerSubscriptionId ||
      existing.rows[0]!.snapshot?.payment?.id !== input.paymentId) {
      throw new Error("PAYMENT_CONTEXT_IDENTITY_CONFLICT");
    }
    return;
  }

  const paymentResult = await client.query<{
    id: string; organizationId: string; subscriptionId: string; providerPaymentId: string | null;
    amountMinor: number; currency: string; status: string; capturedAt: Date | null; createdAt: Date; providerPayload: Record<string, any> | null;
  }>(`SELECT id,"organizationId","subscriptionId","razorpayPaymentId" AS "providerPaymentId","amountMinor",currency,
      status::text AS status,"providerCapturedAt" AS "capturedAt","createdAt","providerPayload"
    FROM payment_transactions WHERE id=$1 AND "organizationId"=$2`, [input.paymentId, input.organizationId]);
  const payment = paymentResult.rows[0];
  if (!payment || payment.status !== "SUCCEEDED" || !payment.providerPaymentId ||
      payment.providerPaymentId !== input.providerPaymentId || payment.providerPayload?.id && payment.providerPayload.id !== input.providerPaymentId ||
      payment.providerPayload?.subscription_id && input.providerSubscriptionId && payment.providerPayload.subscription_id !== input.providerSubscriptionId ||
      payment.providerPayload?.subscription_plan_id && input.providerPlanId && payment.providerPayload.subscription_plan_id !== input.providerPlanId) {
    throw new Error("PAYMENT_CONTEXT_CAPTURE_EVIDENCE_MISMATCH");
  }

  const subscriptionResult = await client.query<{ id: string }>(`
    SELECT id
    FROM organization_subscriptions WHERE id=$1 AND "organizationId"=$2
  `, [payment.subscriptionId, input.organizationId]);
  if (!subscriptionResult.rowCount) throw new Error("PAYMENT_CONTEXT_SUBSCRIPTION_NOT_FOUND");
  const subscription = subscriptionResult.rows[0]!;
  // Never infer payment-time provider identity from the subscription's mutable
  // current mapping; an upgrade may already have replaced it.
  const providerSubscriptionId = input.providerSubscriptionId ?? payment.providerPayload?.subscription_id ?? null;
  let providerPlanId = input.providerPlanId ?? payment.providerPayload?.subscription_plan_id ?? null;
  let periodStart = input.servicePeriodStart ?? (payment.providerPayload?.subscription_current_start ? new Date(payment.providerPayload.subscription_current_start) : null);
  let periodEnd = input.servicePeriodEnd ?? (payment.providerPayload?.subscription_current_end ? new Date(payment.providerPayload.subscription_current_end) : null);
  if (payment.capturedAt && (!periodStart || !periodEnd || periodStart.getTime() > payment.capturedAt.getTime() || periodEnd.getTime() <= payment.capturedAt.getTime())) {
    // A current provider readback can describe a later renewal. Do not attach it
    // to an older payment unless it actually contains that payment timestamp.
    periodStart = null;
    periodEnd = null;
  }
  if ((!periodStart || !periodEnd) && payment.capturedAt) {
    const historicalPeriod = await client.query<{ periodStart: Date; periodEnd: Date }>(`
      SELECT (history.metadata->>'currentPeriodStart')::timestamptz AS "periodStart",
        (history.metadata->>'currentPeriodEnd')::timestamptz AS "periodEnd"
      FROM subscription_history history
      WHERE history."subscriptionId"=$1 AND history."occurredAt"<=$2
        AND history.metadata ? 'currentPeriodStart' AND history.metadata ? 'currentPeriodEnd'
        AND (history.metadata->>'currentPeriodStart')::timestamptz<=$2
        AND (history.metadata->>'currentPeriodEnd')::timestamptz>$2
      ORDER BY history."occurredAt" DESC LIMIT 1
    `, [payment.subscriptionId, payment.capturedAt]);
    periodStart ??= historicalPeriod.rows[0]?.periodStart ?? null;
    periodEnd ??= historicalPeriod.rows[0]?.periodEnd ?? null;
  }
  const planPriceRows = await client.query<{
    id: string; planCode: string; planName: string; providerPlanId: string | null; interval: string; version: number;
    amountMinor: number | null; currency: string; approved: boolean; taxPolicy: Record<string, unknown> | null;
  }>(`SELECT pp.id,p.code AS "planCode",p.name AS "planName",pp."razorpayPlanId" AS "providerPlanId",
      pp.interval::text AS interval,pp.version,pp."amountMinor",pp.currency,pp."isApproved" AS approved,pp."taxPolicy"
    FROM plan_prices pp JOIN plans p ON p.id=pp."planId"
    WHERE ($1::text IS NOT NULL AND pp.id=$1) OR ($1::text IS NULL AND pp."razorpayPlanId"=$2)
    ORDER BY pp.id`, [input.planPriceId ?? null, providerPlanId]);
  const price = planPriceRows.rows.length === 1 ? planPriceRows.rows[0]! : null;
  if (price && providerPlanId === null) providerPlanId = price.providerPlanId;
  const strictExternal = input.executionClass === "RAZORPAY_LIVE" || input.executionClass === "RAZORPAY_TEST_MODE";
  if ((!price || !price.approved || !price.providerPlanId || price.providerPlanId !== providerPlanId || !price.amountMinor || price.currency !== payment.currency) && strictExternal) {
    throw new Error("PAYMENT_CONTEXT_APPROVED_PRICE_REQUIRED");
  }
  if (price && input.purpose !== "UPGRADE" && (price.amountMinor !== payment.amountMinor || price.currency !== payment.currency)) {
    throw new Error("PAYMENT_CONTEXT_AMOUNT_PRICE_MISMATCH");
  }
  if (input.purpose === "UPGRADE" && (!input.upgrade || input.upgrade.differentialMinor !== payment.amountMinor || (price && input.upgrade.destinationPlanPriceId !== price.id))) {
    throw new Error("PAYMENT_CONTEXT_UPGRADE_LEDGER_REQUIRED");
  }
  if (periodStart && periodEnd && periodStart.getTime() >= periodEnd.getTime()) throw new Error("PAYMENT_CONTEXT_PERIOD_INVALID");

  const organizationResult = await client.query<{ id: string; name: string; legalName: string | null; address: string | null; city: string | null; state: string | null; postalCode: string | null; gstin: string | null }>(`
    SELECT id,name,"companyName" AS "legalName","companyAddress" AS address,"companyCity" AS city,
      "companyState" AS state,"companyPincode" AS "postalCode","companyGstNumber" AS gstin
    FROM organizations WHERE id=$1 AND status='ACTIVE' AND "deletedAt" IS NULL
  `, [input.organizationId]);
  const organization = organizationResult.rows[0];
  if (!organization) throw new Error("PAYMENT_CONTEXT_ORGANIZATION_NOT_FOUND");

  const taxRows = payment.capturedAt ? await client.query<{ approvalRef: string; classification: string; placeOfSupplyCode: string; treatment: string; effectiveFrom: Date; effectiveUntil: Date | null }>(`
    SELECT "approvalRef",classification,"placeOfSupplyCode",treatment,"effectiveFrom","effectiveUntil"
    FROM billing_tax_jurisdiction_policies WHERE "organizationId"=$1 AND "isApproved"=true
      AND "effectiveFrom"<=$2 AND ("effectiveUntil" IS NULL OR "effectiveUntil">$2)
    ORDER BY "effectiveFrom" DESC,"createdAt" DESC LIMIT 2
  `, [input.organizationId, payment.capturedAt]) : { rows: [], rowCount: 0 };
  const taxContext = taxRows.rowCount === 1 ? taxRows.rows[0] : null;

  const providerOrderId = input.providerOrderId ?? payment.providerPayload?.order_id ?? null;
  const snapshot = {
    schemaVersion: 1,
    organization: { ...organization, historicalProfileVerified: true },
    payment: {
      id: payment.id, providerPaymentId: input.providerPaymentId, providerOrderId,
      purpose: input.purpose, capturedAmountMinor: payment.amountMinor, currency: payment.currency,
      capturedAt: payment.capturedAt?.toISOString() ?? null, providerCreatedAt: payment.createdAt?.toISOString() ?? null,
      providerInvoiceId: payment.providerPayload?.invoice_id ?? null, providerInvoiceUrl: payment.providerPayload?.invoice_short_url ?? null,
      providerInvoiceStatus: payment.providerPayload?.invoice_status ?? null,
    },
    subscription: {
      localId: payment.subscriptionId, providerSubscriptionId, providerPlanId, planPriceId: price?.id ?? input.planPriceId ?? null,
      planCode: price?.planCode ?? null, planName: price?.planName ?? null, billingInterval: price?.interval ?? null,
      priceVersion: price?.version ?? null, priceAmountMinor: price?.amountMinor ?? null, priceCurrency: price?.currency ?? null,
      priceApproved: price?.approved ?? false, servicePeriodStart: periodStart?.toISOString() ?? null,
      servicePeriodEnd: periodEnd?.toISOString() ?? null,
    },
    taxContext: taxContext ? {
      approvalRef: taxContext.approvalRef, classification: taxContext.classification,
      placeOfSupplyCode: taxContext.placeOfSupplyCode, treatment: taxContext.treatment,
      effectiveFrom: taxContext.effectiveFrom.toISOString(), effectiveUntil: taxContext.effectiveUntil?.toISOString() ?? null,
    } : null,
    upgrade: input.upgrade ? { ...input.upgrade } : null,
    executionClass: input.executionClass,
    source: input.source,
    missingFacts: [
      ...(providerSubscriptionId ? [] : ["PROVIDER_SUBSCRIPTION_ID"]),
      ...(providerPlanId ? [] : ["PROVIDER_PLAN_ID"]),
      ...(payment.capturedAt ? [] : ["CAPTURE_TIMESTAMP"]),
      ...(price ? [] : ["HISTORICAL_PLAN_PRICE"]),
      ...(periodStart && periodEnd ? [] : ["SERVICE_PERIOD"]),
      ...(organization.legalName && organization.address && organization.state ? [] : ["CUSTOMER_BILLING_PROFILE"]),
      ...(taxContext ? [] : ["APPROVED_TAX_CONTEXT"]),
      ...(input.executionClass === "UNKNOWN" ? ["EXECUTION_CLASS"] : []),
    ],
  };
  const fingerprint = `sha256:${createHash("sha256").update(stableJson(snapshot)).digest("hex")}`;
  const inserted = await client.query(`INSERT INTO billing_payment_contexts
      ("paymentId","organizationId",purpose,"executionClass","providerPaymentId","providerSubscriptionId","providerOrderId",
       "providerPlanId","planPriceId","servicePeriodStart","servicePeriodEnd",snapshot,"snapshotFingerprint",source)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14)
    ON CONFLICT ("paymentId") DO NOTHING RETURNING "paymentId"`, [
    payment.id,input.organizationId,input.purpose,input.executionClass,input.providerPaymentId,providerSubscriptionId,providerOrderId,
    providerPlanId,price?.id ?? input.planPriceId ?? null,periodStart,periodEnd,JSON.stringify(snapshot),fingerprint,input.source,
  ]);
  if (inserted.rowCount === 1) return;
  const collision = await client.query<{ providerPaymentId: string; providerSubscriptionId: string | null; snapshot: Record<string, any> }>(`
    SELECT "providerPaymentId","providerSubscriptionId",snapshot FROM billing_payment_contexts WHERE "paymentId"=$1 AND "organizationId"=$2
  `, [payment.id,input.organizationId]);
  if (!collision.rowCount || collision.rows[0]!.providerPaymentId !== input.providerPaymentId ||
      collision.rows[0]!.providerSubscriptionId !== providerSubscriptionId ||
      collision.rows[0]!.snapshot?.payment?.capturedAmountMinor !== payment.amountMinor ||
      collision.rows[0]!.snapshot?.payment?.currency !== payment.currency) throw new Error("PAYMENT_CONTEXT_IDENTITY_CONFLICT");
}
