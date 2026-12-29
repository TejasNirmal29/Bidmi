import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { calculateProvisionalUpgradeFinancials } from "../domain/upgrade-financial-calculator.mts";
import { classifyRazorpayKeyId } from "../domain/razorpay-key-id-policy.mts";
import { persistImmutableBillingPaymentContext } from "../repositories/billing-payment-context.repository.mts";
import { isBuyerRazorpayTestUpgradeEnabled } from "../providers/razorpay/buyer-test-upgrade-policy.mts";

export type SyntheticUpgradeActor = { organizationId: string; userId: string };
export type UpgradeExecutionClass = "SYNTHETIC_ONLY" | "RAZORPAY_ADAPTER_MOCK" | "RAZORPAY_TEST_MODE";
const policyVersion = "UPWARD_SAME_INTERVAL_SYNTHETIC_V1";
const quoteTtlMs = 20 * 60_000;
const allowedTargets: Record<string, readonly string[]> = { BASIC: ["BUSINESS", "ENTERPRISE"], BUSINESS: ["ENTERPRISE"], ENTERPRISE: [] };

type NormalizedUpgradeTaxPolicy = { pricingMode: "INCLUSIVE" | "EXCLUSIVE"; taxRateBps: number };

/** Normalize the legacy PlanPrice.taxPolicy format used by seeded/admin plan prices. */
function normalizeUpgradeTaxPolicy(value: Record<string, unknown> | null): NormalizedUpgradeTaxPolicy | null {
  if (!value) return null;
  const pricingMode = value.pricingMode;
  const taxRateBps = value.taxRateBps;
  if ((pricingMode !== "INCLUSIVE" && pricingMode !== "EXCLUSIVE") || typeof taxRateBps !== "number") return null;
  return { pricingMode, taxRateBps };
}

export function resolveUpgradeTaxTreatment(source: Record<string, unknown> | null, destination: Record<string, unknown> | null, allowUnresolved: boolean, sourceLabel = "source plan", destinationLabel = "destination plan", interval = "selected") {
  if (!source && !destination && allowUnresolved) return "UNRESOLVED" as const;
  const sourcePolicy = normalizeUpgradeTaxPolicy(source);
  const destinationPolicy = normalizeUpgradeTaxPolicy(destination);
  if (!sourcePolicy || !destinationPolicy) throw new SyntheticUpgradeError(409, `UPGRADE_TAX_PRICING_POLICY_UNAVAILABLE: Configure explicit pricingMode and taxRateBps for ${!sourcePolicy ? sourceLabel : destinationLabel} (${interval}).`);
  if (sourcePolicy.taxRateBps !== destinationPolicy.taxRateBps || sourcePolicy.taxRateBps !== 1_800 || sourcePolicy.pricingMode !== destinationPolicy.pricingMode) {
    throw new SyntheticUpgradeError(409, `UPGRADE_TAX_PRICING_POLICY_MISMATCH: ${sourceLabel} (${sourcePolicy.pricingMode}, ${sourcePolicy.taxRateBps} bps) and ${destinationLabel} (${destinationPolicy.pricingMode}, ${destinationPolicy.taxRateBps} bps) must match approved 18% GST pricing.`);
  }
  if (sourcePolicy.pricingMode === "INCLUSIVE") return "TAX_INCLUSIVE_18_GST" as const;
  return "TAX_EXCLUSIVE_18_GST" as const;
}

export function isSyntheticUpgradeTransitionAllowed(
  sourcePlanCode: string,
  destinationPlanCode: string,
  sourceInterval: string,
  destinationInterval: string = sourceInterval,
): boolean {
  const supportedIntervalChange = sourceInterval === destinationInterval || (sourceInterval === "MONTH" && destinationInterval === "YEAR");
  const annualCommitmentUpgrade = sourcePlanCode === destinationPlanCode && sourceInterval === "MONTH" && destinationInterval === "YEAR";
  return supportedIntervalChange && (sourceInterval === "MONTH" || sourceInterval === "YEAR") &&
    (destinationInterval === "MONTH" || destinationInterval === "YEAR") &&
    (annualCommitmentUpgrade || (allowedTargets[sourcePlanCode] ?? []).includes(destinationPlanCode));
}

/**
 * Price to compare within the current paid service period. A monthly buyer may
 * move to an annual plan immediately: charge only the annual plan's monthly
 * equivalent for the remaining monthly term, then begin annual recurring
 * charges at the monthly renewal boundary.
 */
export function destinationPriceForCurrentPeriod(
  destinationPriceMinor: number,
  sourceInterval: string,
  destinationInterval: string,
): number {
  if (!Number.isSafeInteger(destinationPriceMinor) || destinationPriceMinor <= 0) throw new RangeError("destination price must be positive integer paise");
  if (sourceInterval === destinationInterval) return destinationPriceMinor;
  if (sourceInterval === "MONTH" && destinationInterval === "YEAR") {
    return Number((BigInt(destinationPriceMinor) + 6n) / 12n);
  }
  throw new SyntheticUpgradeError(409, "UPGRADE_CROSS_INTERVAL_CHANGE_UNSUPPORTED");
}

export class SyntheticUpgradeError extends Error {
  constructor(readonly statusCode: number, message: string) { super(message); this.name = "SyntheticUpgradeError"; }
}

export function isSyntheticUpgradeExecutionConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV === "production" || env.BILLING_MODE === "live" ||
      env.BIDMI_UPGRADE_SYNTHETIC_EXECUTION_ENABLED !== "true" ||
      env.BIDMI_TEST_TARGET_KIND !== "DISPOSABLE_POSTGRES_CLUSTER" ||
      env.BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED === "true" ||
      env.BILLING_PLAN_CHANGE_EXECUTION_ENABLED === "true") return false;
  try {
    const database = new URL(env.DATABASE_URL ?? "");
    return ["127.0.0.1", "localhost", "::1"].includes(database.hostname) &&
      /^bidmi_test_[a-z0-9_]+$/i.test(decodeURIComponent(database.pathname.slice(1))) &&
      Boolean(env.BIDMI_TEST_EXPECTED_DATABASE && env.BIDMI_TEST_EXPECTED_USER && env.BIDMI_TEST_EXPECTED_PORT && env.BIDMI_TEST_EXPECTED_SYSTEM_ID);
  } catch { return false; }
}

/** All writes here are local synthetic ledger writes; this class has no provider/network dependency. */
export class SyntheticUpgradeVerticalSliceService {
  constructor(
    private readonly pool: Pool,
    private readonly enabled: boolean,
    private readonly executionClass: UpgradeExecutionClass = "SYNTHETIC_ONLY",
  ) {}

  async availability(actor: SyntheticUpgradeActor) {
    this.assertActor(actor);
    if (!this.enabled) return { enabled: false, executionClass: "SYNTHETIC_ONLY" as const, supported: false, blocker: "Synthetic execution is disabled outside a verified disposable test runtime" };
    await this.assertDisposableDatabase();
    const result = await this.pool.query<{
      subscriptionId: string; planCode: string; interval: string; amountMinor: number; currency: string;
      periodStart: Date; periodEnd: Date; version: number; paymentId: string | null; capturedAt: string | null;
      destinations: Array<{ planCode: string; priceId: string; amountMinor: number; interval: "MONTH" | "YEAR" }> | null;
    }>(`
      SELECT s.id AS "subscriptionId", p.code AS "planCode", pp.interval::text AS interval,
        pp."amountMinor", pp.currency, s."currentPeriodStart" AS "periodStart", s."currentPeriodEnd" AS "periodEnd", s.version,
        payment.id AS "paymentId", COALESCE(payment."providerCapturedAt",payment."providerCreatedAt",payment."createdAt",s."currentPeriodStart")::text AS "capturedAt",
        dest.destinations
      FROM organization_subscriptions s
      JOIN plan_prices pp ON pp.id=s."planPriceId"
      JOIN plans p ON p.id=pp."planId"
      LEFT JOIN LATERAL (
        SELECT pt.id,pt."providerPayload",pt."providerCapturedAt",pt."providerCreatedAt",pt."createdAt" FROM payment_transactions pt
        WHERE pt."organizationId"=s."organizationId" AND pt."subscriptionId"=s.id
          AND pt.status='SUCCEEDED' AND pt.currency=pp.currency
          AND (pt."amountMinor"=pp."amountMinor" OR EXISTS (
            SELECT 1 FROM billing_upgrade_synthetic_operations op
            JOIN billing_upgrade_synthetic_quotes uq ON uq.id=op."quoteId" AND uq."organizationId"=op."organizationId"
            WHERE op."organizationId"=s."organizationId" AND op."subscriptionId"=s.id
              AND op."paymentId"=pt."razorpayPaymentId" AND op.status IN ('SOURCE_CANCELLED','COMPLETED')
              AND uq."destinationPlanPriceId"=s."planPriceId"
          ))
          AND pt."razorpayPaymentId" ~ '^pay_[A-Za-z0-9]+$'
          AND ($2='RAZORPAY_TEST_MODE' OR pt."providerPayload"->>'syntheticOnly'='true')
          AND pt."providerPayload"->>'status'='captured'
          AND (NULLIF(pt."providerPayload"->>'subscription_id','') IS NULL OR pt."providerPayload"->>'subscription_id'=s."razorpaySubscriptionId")
          AND COALESCE(pt."providerCapturedAt",pt."providerCreatedAt",pt."createdAt")>=s."currentPeriodStart"-INTERVAL '24 hours'
          AND COALESCE(pt."providerCapturedAt",pt."providerCreatedAt",pt."createdAt")<s."currentPeriodEnd"
          AND COALESCE(NULLIF(pt."providerPayload"->>'amount_refunded','')::bigint,0)=0
          AND COALESCE(pt."providerPayload"->>'refund_status','none') IN ('none','')
          AND COALESCE(pt."providerPayload"->>'dispute_status','none') IN ('none','')
        ORDER BY COALESCE(pt."providerCapturedAt",pt."providerCreatedAt",pt."createdAt") DESC NULLS LAST LIMIT 1
      ) payment ON TRUE
      LEFT JOIN LATERAL (
        SELECT json_agg(json_build_object('planCode',candidate.code,'priceId',candidate.id,'amountMinor',candidate."amountMinor",'interval',candidate.interval)
          ORDER BY CASE candidate.code WHEN 'BUSINESS' THEN 1 WHEN 'ENTERPRISE' THEN 2 ELSE 3 END) AS destinations
        FROM (SELECT DISTINCT ON (dp.code,d.interval) dp.code,d.id,d."amountMinor",d.interval::text AS interval
          FROM plan_prices d JOIN plans dp ON dp.id=d."planId"
          WHERE ((p.code='BASIC' AND dp.code IN ('BUSINESS','ENTERPRISE')) OR (p.code='BUSINESS' AND dp.code='ENTERPRISE')
            OR (p.code=dp.code AND pp.interval='MONTH' AND d.interval='YEAR'))
            AND dp."isActive"=TRUE AND dp."isInternal"=FALSE AND d.currency=pp.currency
            AND d."isApproved"=TRUE AND d."effectiveFrom"<=clock_timestamp()
            AND (d."effectiveUntil" IS NULL OR d."effectiveUntil">clock_timestamp())
          ORDER BY dp.code,d.interval,d."effectiveFrom" DESC,d.version DESC) candidate
      ) dest ON TRUE
      WHERE s."organizationId"=$1 AND s.status IN ('ACTIVE','SCHEDULED_CANCELLATION') AND s."currentPeriodEnd">clock_timestamp()
      ORDER BY s."updatedAt" DESC LIMIT 1`, [actor.organizationId, this.executionClass]);
    const row = result.rows[0];
    const destinations = row?.destinations ?? [];
    const supported = Boolean(row && ["BASIC", "BUSINESS", "ENTERPRISE"].includes(row.planCode) &&
      row.paymentId && row.capturedAt && destinations.length && row.periodStart && row.periodEnd && row.periodEnd > row.periodStart);
    return {
      enabled: true, executionClass: this.executionClass, supported,
      blocker: supported ? null : "A captured payment matching the active subscription price, an active paid plan subscription, and an approved higher-tier or Monthly-to-Annual price are required",
      subscription: supported ? { planCode: row!.planCode, interval: row!.interval, amountMinor: row!.amountMinor, currency: row!.currency,
        periodStart: row!.periodStart, periodEnd: row!.periodEnd, renewalAt: row!.periodEnd, remainingCycles: row!.interval === "MONTH" ? 12 : 1 } : null,
      destinations: supported ? destinations.map((destination) => ({ ...destination, currency: row!.currency })) : [],
      destination: supported ? { ...destinations[0]!, currency: row!.currency } : null,
    };
  }

  async createQuote(actor: SyntheticUpgradeActor, input: { idempotencyKey: string; destinationPlanCode: string; destinationInterval?: "MONTH" | "YEAR"; executionClass?: UpgradeExecutionClass }) {
    this.requireEnabled(actor);
    await this.assertDisposableDatabase();
    if (!input.idempotencyKey?.trim() || input.idempotencyKey.length > 160) throw new SyntheticUpgradeError(400, "IDEMPOTENCY_KEY_REQUIRED");
    const executionClass = input.executionClass ?? "SYNTHETIC_ONLY";
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query<{ id: string; quoteFingerprint: string; snapshot: Record<string, unknown>; expiresAt: Date }>(
        `SELECT id,"quoteFingerprint",snapshot,"expiresAt" FROM billing_upgrade_synthetic_quotes WHERE "organizationId"=$1 AND "idempotencyKey"=$2 AND snapshot->>'actorUserId'=$3`,
        [actor.organizationId, input.idempotencyKey, actor.userId]);
      if (existing.rowCount) {
        const prior = existing.rows[0]!;
        const requestedInterval = input.destinationInterval ?? prior.snapshot.destinationInterval ?? prior.snapshot.sourceInterval;
        const existingInterval = prior.snapshot.destinationInterval ?? prior.snapshot.sourceInterval;
        if (prior.snapshot.destinationPlanCode !== input.destinationPlanCode || existingInterval !== requestedInterval || prior.snapshot.executionClass !== executionClass) throw new SyntheticUpgradeError(409, "QUOTE_IDEMPOTENCY_KEY_CONFLICT");
        await client.query("COMMIT"); return this.quoteView(prior);
      }
      const source = await this.loadSource(client, actor.organizationId, true, input.destinationPlanCode, executionClass, input.destinationInterval);
      if (!source || !isSyntheticUpgradeTransitionAllowed(source.planCode, input.destinationPlanCode, source.interval, source.destinationInterval) || !source.destinationPriceId) {
        throw new SyntheticUpgradeError(409, "SYNTHETIC_UPWARD_SAME_INTERVAL_UPGRADE_UNAVAILABLE");
      }
      const scheduledReplacement = await client.query<{ id: string }>(
        `SELECT id FROM billing_subscription_replacements
         WHERE "organizationId"=$1 AND kind='PLAN_CHANGE'
           AND status IN ('CREATING','AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED')
         LIMIT 1`,
        [actor.organizationId],
      );
      if (scheduledReplacement.rowCount) {
        throw new SyntheticUpgradeError(409, "Cancel the scheduled plan change before starting an immediate upgrade");
      }
      const now = source.now;
      const expiresAt = new Date(now.getTime() + quoteTtlMs);
      const taxTreatment = resolveUpgradeTaxTreatment(source.sourceTaxPolicy, source.destinationTaxPolicy, executionClass === "SYNTHETIC_ONLY",
        `${source.planCode} source`, `${input.destinationPlanCode} destination`, source.destinationInterval);
      const destinationPriceForCurrentPeriodMinor = destinationPriceForCurrentPeriod(
        source.destinationAmountMinor, source.interval, source.destinationInterval,
      );
      const calc = calculateProvisionalUpgradeFinancials({
        actualSourcePaidMinor: source.sourcePaymentAmountMinor,
        destinationPeriodPriceMinor: destinationPriceForCurrentPeriodMinor,
        providerPeriodStart: source.periodStart,
        providerPeriodEnd: source.periodEnd,
        quoteInstant: now,
        interval: source.interval as "MONTH" | "YEAR",
        taxTreatment,
      });
      const isProviderBackedExecution = executionClass === "RAZORPAY_TEST_MODE" || executionClass === "RAZORPAY_ADAPTER_MOCK";
      const snapshot = {
        executionClass, policyVersion: executionClass === "SYNTHETIC_ONLY" ? policyVersion
          : executionClass === "RAZORPAY_TEST_MODE" ? "RAZORPAY_TEST_MODE_V1" : "RAZORPAY_ADAPTER_MOCK_V1",
        collectionStrategy: executionClass === "SYNTHETIC_ONLY"
          ? "SINGLE_SYNTHETIC_DIFFERENTIAL"
          : "ONE_RAZORPAY_SUBSCRIPTION_CHECKOUT_WITH_UPFRONT_DIFFERENTIAL",
        sourcePlanCode: source.planCode, sourceInterval: source.interval, destinationPlanCode: input.destinationPlanCode,
        destinationInterval: source.destinationInterval, actorUserId: actor.userId, sourceSubscriptionVersion: source.version,
        sourcePaidMinor: source.sourcePaymentAmountMinor,
        sourceCreditMinor: calc.unusedSourceCreditMinor, destinationPriceMinor: source.destinationAmountMinor,
        destinationRemainderMinor: calc.destinationRemainderMinor, payableMinor: calc.payableMinor,
        currency: "INR", periodStart: source.periodStart.toISOString(), periodEnd: source.periodEnd.toISOString(),
        renewalAt: source.periodEnd.toISOString(),
        // The replacement begins at the current paid period boundary and
        // continues recurring on the destination plan. Razorpay supports up
        // to 1,200 monthly or 100 yearly cycles.
        remainingCycles: isProviderBackedExecution
          ? (source.destinationInterval === "MONTH" ? 1200 : 100)
          : (source.destinationInterval === "MONTH" ? 12 : 1),
        taxTreatment, taxableValueMinor: calc.taxableValueMinor, gstAmountMinor: calc.gstAmountMinor,
        pricingMode: source.sourceTaxPolicy?.pricingMode ?? null,
      };
      const fingerprint = createHash("sha256").update(JSON.stringify({
        organizationId: actor.organizationId, userId: actor.userId, subscriptionId: source.subscriptionId,
        sourcePriceId: source.sourcePriceId, destinationPriceId: source.destinationPriceId,
        sourcePaymentTransactionId: source.sourcePaymentTransactionId, sourceProviderPaymentId: source.sourceProviderPaymentId,
        sourceCapturedAt: source.sourceCapturedAt.toISOString(), periodStart: source.periodStart.toISOString(),
        periodEnd: source.periodEnd.toISOString(), now: now.toISOString(), expiresAt: expiresAt.toISOString(), snapshot,
      })).digest("hex");
      const id = randomUUID();
      const inserted = await client.query<{ id: string }>(`INSERT INTO billing_upgrade_synthetic_quotes (
        id,"organizationId","subscriptionId","sourcePlanPriceId","destinationPlanPriceId","sourcePaymentTransactionId",
        "sourcePaymentProviderId","sourceCapturedAt","sourcePaidMinor","sourceCreditMinor","destinationPriceMinor",
        "destinationRemainderMinor","payableMinor",currency,"periodStart","periodEnd","renewalAt","remainingCycles",
        "quoteFingerprint","policyVersion","executionClass","idempotencyKey","expiresAt",snapshot,"createdAt"
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'INR',$14,$15,$15,$16,$17,$18,$23,$19,$20,$21::jsonb,$22)
      ON CONFLICT ("organizationId","idempotencyKey") DO NOTHING RETURNING id`, [
        id, actor.organizationId, source.subscriptionId, source.sourcePriceId, source.destinationPriceId,
        source.sourcePaymentTransactionId, source.sourceProviderPaymentId, source.sourceCapturedAt,
        source.sourcePaymentAmountMinor, calc.unusedSourceCreditMinor, source.destinationAmountMinor,
        calc.destinationRemainderMinor, calc.payableMinor, source.periodStart, source.periodEnd,
        snapshot.remainingCycles, fingerprint, String(snapshot.policyVersion), input.idempotencyKey, expiresAt, JSON.stringify(snapshot), now, executionClass,
      ]);
      if (inserted.rowCount !== 1) {
        const replay = await client.query<{ id: string; quoteFingerprint: string; snapshot: Record<string, unknown>; expiresAt: Date }>(
          `SELECT id,"quoteFingerprint",snapshot,"expiresAt" FROM billing_upgrade_synthetic_quotes WHERE "organizationId"=$1 AND "idempotencyKey"=$2`,
          [actor.organizationId, input.idempotencyKey]);
        if (!replay.rowCount || replay.rows[0]!.quoteFingerprint !== fingerprint) throw new SyntheticUpgradeError(409, "QUOTE_IDEMPOTENCY_KEY_CONFLICT");
        await client.query("COMMIT");
        return this.quoteView(replay.rows[0]!);
      }
      await client.query("COMMIT");
      return { id, quoteFingerprint: fingerprint, snapshot, expiresAt, executionClass, consentRequired: true };
    } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
    finally { client.release(); }
  }

  async consent(actor: SyntheticUpgradeActor, input: { quoteId: string; quoteFingerprint: string; consentVersion: string; idempotencyKey: string }) {
    this.requireEnabled(actor);
    await this.assertDisposableDatabase();
    const expectedExecutionClass: UpgradeExecutionClass = input.consentVersion === "razorpay-test-mode-consent-v1" ? "RAZORPAY_TEST_MODE"
      : input.consentVersion === "razorpay-adapter-mock-consent-v1" ? "RAZORPAY_ADAPTER_MOCK" : "SYNTHETIC_ONLY";
    if (!(["synthetic-upgrade-consent-v1", "razorpay-adapter-mock-consent-v1", "razorpay-test-mode-consent-v1"] as string[]).includes(input.consentVersion) || !input.idempotencyKey?.trim()) throw new SyntheticUpgradeError(400, "CONSENT_VERSION_OR_IDEMPOTENCY_INVALID");
    const result = await this.pool.query<{ id: string }>(`INSERT INTO billing_upgrade_synthetic_consents
      (id,"organizationId","quoteId","actorUserId","quoteFingerprint","consentVersion","consentSnapshot","consentedAt","idempotencyKey")
      SELECT $1,q."organizationId",q.id,$2,$3,$4,$5::jsonb,clock_timestamp(),$6
      FROM billing_upgrade_synthetic_quotes q WHERE q.id=$7 AND q."organizationId"=$8
        AND q."quoteFingerprint"=$3 AND q."expiresAt">clock_timestamp() AND q."executionClass"=$9
      ON CONFLICT DO NOTHING RETURNING id`, [randomUUID(), actor.userId, input.quoteFingerprint, input.consentVersion,
      JSON.stringify({ acceptedQuoteFingerprint: input.quoteFingerprint, executionClass: expectedExecutionClass, noRealPayment: expectedExecutionClass !== "RAZORPAY_TEST_MODE" }),
      input.idempotencyKey, input.quoteId, actor.organizationId, expectedExecutionClass]);
    if (result.rowCount !== 1) {
      const prior = await this.pool.query<{ id: string; actorUserId: string; quoteFingerprint: string; consentVersion: string }>(
        `SELECT id,"actorUserId","quoteFingerprint","consentVersion" FROM billing_upgrade_synthetic_consents WHERE "organizationId"=$1 AND "quoteId"=$2`,
        [actor.organizationId, input.quoteId]);
      if (prior.rowCount !== 1 || prior.rows[0]!.actorUserId !== actor.userId || prior.rows[0]!.quoteFingerprint !== input.quoteFingerprint || prior.rows[0]!.consentVersion !== input.consentVersion) {
        throw new SyntheticUpgradeError(409, "QUOTE_CONSENT_MISSING_EXPIRED_OR_CONFLICTED");
      }
      return { consentId: prior.rows[0]!.id, quoteId: input.quoteId, consented: true, replayed: true };
    }
    return { consentId: result.rows[0]!.id, quoteId: input.quoteId, consented: true, replayed: false };
  }

  async execute(actor: SyntheticUpgradeActor, input: { quoteId: string; quoteFingerprint: string; idempotencyKey: string }) {
    this.requireEnabled(actor);
    await this.assertDisposableDatabase();
    if (!input.idempotencyKey?.trim()) throw new SyntheticUpgradeError(400, "IDEMPOTENCY_KEY_REQUIRED");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
      const prior = await client.query<{ id: string; status: string; replacementSubscriptionId: string | null; paymentId: string | null; invoiceId: string | null; actorUserId: string; idempotencyKey: string; quoteFingerprint: string }>(
        `SELECT o.id,o.status,o."replacementSubscriptionId",o."paymentId",o."invoiceId",o."actorUserId",o."idempotencyKey",q."quoteFingerprint"
         FROM billing_upgrade_synthetic_operations o JOIN billing_upgrade_synthetic_quotes q ON q.id=o."quoteId" AND q."organizationId"=o."organizationId"
         WHERE o."organizationId"=$1 AND o."quoteId"=$2 FOR UPDATE OF o`,
        [actor.organizationId, input.quoteId]);
      if (prior.rowCount) {
        if (prior.rows[0]!.actorUserId !== actor.userId || prior.rows[0]!.idempotencyKey !== input.idempotencyKey || prior.rows[0]!.quoteFingerprint !== input.quoteFingerprint) {
          throw new SyntheticUpgradeError(409, "UPGRADE_OPERATION_REPLAY_CONFLICT");
        }
        await client.query("COMMIT");
        await this.processInvoiceOutbox(10);
        const recovered = await this.pool.query<{ status: string }>(`SELECT status FROM billing_upgrade_synthetic_operations WHERE id=$1 AND "organizationId"=$2`, [prior.rows[0]!.id, actor.organizationId]);
        return { operationId: prior.rows[0]!.id, status: recovered.rows[0]?.status ?? prior.rows[0]!.status, replacementSubscriptionId: prior.rows[0]!.replacementSubscriptionId, paymentId: prior.rows[0]!.paymentId, invoiceId: prior.rows[0]!.invoiceId, executionClass: "SYNTHETIC_ONLY", replayed: true };
      }
      const found = await client.query<{
        quoteId: string; subscriptionId: string; sourcePlanPriceId: string; destinationPlanPriceId: string;
        sourcePaymentTransactionId: string; sourcePaymentProviderId: string; sourceCreditMinor: number; destinationRemainderMinor: number;
        payableMinor: number; periodStart: Date; periodEnd: Date; remainingCycles: number; snapshot: Record<string, unknown>;
        quoteFingerprint: string; expectedVersion: number; quoteExpiry: Date;
      }>(`SELECT q.id AS "quoteId",q."subscriptionId",q."sourcePlanPriceId",q."destinationPlanPriceId",q."sourcePaymentTransactionId",
        q."sourcePaymentProviderId",q."sourceCreditMinor",q."destinationRemainderMinor",q."payableMinor",q."periodStart",q."periodEnd",
        q."remainingCycles",q.snapshot,q."quoteFingerprint",s.version AS "expectedVersion",q."expiresAt" AS "quoteExpiry"
        FROM billing_upgrade_synthetic_quotes q JOIN organization_subscriptions s ON s.id=q."subscriptionId" AND s."organizationId"=q."organizationId"
        JOIN payment_transactions pt ON pt.id=q."sourcePaymentTransactionId" AND pt."organizationId"=q."organizationId"
          AND pt."subscriptionId"=q."subscriptionId" AND pt."razorpayPaymentId"=q."sourcePaymentProviderId"
          AND (pt."amountMinor"=q."sourcePaidMinor" OR EXISTS (
            SELECT 1 FROM billing_upgrade_synthetic_operations op
            JOIN billing_upgrade_synthetic_quotes uq ON uq.id=op."quoteId" AND uq."organizationId"=op."organizationId"
            WHERE op."organizationId"=q."organizationId" AND op."subscriptionId"=s.id
              AND op."paymentId"=pt."razorpayPaymentId" AND op.status IN ('SOURCE_CANCELLED','COMPLETED')
              AND uq."destinationPlanPriceId"=q."sourcePlanPriceId"
          )) AND pt.currency=q.currency AND pt.status='SUCCEEDED'
          AND pt."providerCapturedAt"=q."sourceCapturedAt" AND pt."providerPayload"->>'syntheticOnly'='true'
          AND pt."providerPayload"->>'status'='captured' AND pt."providerPayload"->>'subscription_id'=s."razorpaySubscriptionId"
          AND COALESCE(NULLIF(pt."providerPayload"->>'amount_refunded','')::bigint,0)=0
          AND COALESCE(pt."providerPayload"->>'refund_status','none') IN ('none','')
          AND COALESCE(pt."providerPayload"->>'dispute_status','none') IN ('none','')
        JOIN billing_upgrade_synthetic_consents c ON c."quoteId"=q.id AND c."organizationId"=q."organizationId" AND c."actorUserId"=$3
          AND c."quoteFingerprint"=q."quoteFingerprint"
        WHERE q.id=$1 AND q."organizationId"=$2 AND q."quoteFingerprint"=$4 AND q."expiresAt">clock_timestamp()
          AND q."executionClass"='SYNTHETIC_ONLY' AND s.status='ACTIVE' AND s."planPriceId"=q."sourcePlanPriceId"
          AND s."currentPeriodStart"=q."periodStart" AND s."currentPeriodEnd"=q."periodEnd"
          AND EXISTS (SELECT 1 FROM plan_prices dp JOIN plans dplan ON dplan.id=dp."planId"
            WHERE dp.id=q."destinationPlanPriceId" AND dp."isApproved"=TRUE AND dplan."isActive"=TRUE
              AND dp."effectiveFrom"<=clock_timestamp() AND (dp."effectiveUntil" IS NULL OR dp."effectiveUntil">clock_timestamp()))
        FOR UPDATE OF q,s,pt`, [input.quoteId, actor.organizationId, actor.userId, input.quoteFingerprint]);
      const q = found.rows[0];
      if (!q) throw new SyntheticUpgradeError(409, "QUOTE_CONSENT_EXPIRED_OR_SUBSCRIPTION_CHANGED");
      const operationId = randomUUID();
      const replacementId = `syn_sub_${operationId.replaceAll("-", "")}`;
      const paymentId = q.payableMinor > 0 ? `syn_pay_${operationId.replaceAll("-", "")}` : null;
      const invoiceId = `syn_inv_${operationId.replaceAll("-", "")}`;
      const leaseToken = randomUUID();
      await client.query(`INSERT INTO billing_upgrade_synthetic_operations
        (id,"organizationId","quoteId","subscriptionId","actorUserId",status,"executionClass","idempotencyKey","expectedSubscriptionVersion","leaseToken","leaseExpiresAt","fencingGeneration")
        VALUES ($1,$2,$3,$4,$5,'ACCEPTED','SYNTHETIC_ONLY',$6,$7,$8,clock_timestamp()+interval '2 minutes',1)`,
      [operationId, actor.organizationId, q.quoteId, q.subscriptionId, actor.userId, input.idempotencyKey, q.expectedVersion, leaseToken]);
      const reservedMinor = Math.min(q.sourceCreditMinor, q.destinationRemainderMinor);
      if (reservedMinor > 0) await client.query(`INSERT INTO billing_upgrade_synthetic_credit_reservations
        (id,"organizationId","quoteId","operationId","sourcePaymentTransactionId","amountMinor",currency,status)
        VALUES ($1,$2,$3,$4,$5,$6,'INR','RESERVED')`, [randomUUID(), actor.organizationId, q.quoteId, operationId, q.sourcePaymentTransactionId, reservedMinor]);

      const persistStep = async (step: string, details: Record<string, unknown>) => {
        await client.query(`INSERT INTO billing_upgrade_synthetic_provider_steps (id,"organizationId","operationId",step,"idempotencyKey",status,request,response,"confirmedAt")
          VALUES ($1,$2,$3,$4,$5,'CONFIRMED',$6::jsonb,$7::jsonb,clock_timestamp())`, [randomUUID(), actor.organizationId, operationId, step,
          `${operationId}:${step}`, JSON.stringify({ executionClass: "SYNTHETIC_ONLY", ...details }), JSON.stringify({ ...details, confirmed: true })]);
      };
      await persistStep("REPLACEMENT_CREATE", { replacementSubscriptionId: replacementId, planPriceId: q.destinationPlanPriceId });
      await client.query(`UPDATE billing_upgrade_synthetic_operations SET status='REPLACEMENT_CREATED',"replacementSubscriptionId"=$3,"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND "leaseToken"=$4 AND "fencingGeneration"=1`, [operationId, actor.organizationId, replacementId, leaseToken]);
      await persistStep("MANDATE_AUTHORIZATION", { replacementSubscriptionId: replacementId, authorization: "SYNTHETIC_AUTHORIZED" });
      await client.query(`UPDATE billing_upgrade_synthetic_operations SET status='AUTHORIZED',"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND "leaseToken"=$3 AND "fencingGeneration"=1`, [operationId, actor.organizationId, leaseToken]);
      if (paymentId) {
        await persistStep("COLLECTION", { strategy: "SINGLE_SYNTHETIC_DIFFERENTIAL", amountMinor: q.payableMinor, currency: "INR", paymentId });
        await client.query(`INSERT INTO billing_upgrade_synthetic_payments
          (id,"organizationId","operationId","quoteId","amountMinor",currency,status,"capturedAt","providerPaymentId","syntheticOnly")
          VALUES ($1,$2,$3,$4,$5,'INR','CAPTURED',clock_timestamp(),$6,TRUE)`, [randomUUID(), actor.organizationId, operationId, q.quoteId, q.payableMinor, paymentId]);
        await client.query(`INSERT INTO payment_transactions
          (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
          VALUES ($1,$2,$3,$4,$5,$6,'INR','SUCCEEDED',clock_timestamp(),clock_timestamp(),$7::jsonb,clock_timestamp(),clock_timestamp())`,
        [randomUUID(), actor.organizationId, q.subscriptionId, `synthetic-upgrade:${operationId}`, paymentId, q.payableMinor,
          JSON.stringify({ syntheticOnly: true, executionClass: "SYNTHETIC_ONLY", status: "captured", method: "synthetic_differential", operationId, quoteId: q.quoteId })]);
        const paymentRow = await client.query<{ id: string }>(`SELECT id FROM payment_transactions WHERE "organizationId"=$1 AND "razorpayPaymentId"=$2`, [actor.organizationId,paymentId]);
        await persistImmutableBillingPaymentContext(client, {
          paymentId: paymentRow.rows[0]!.id, organizationId: actor.organizationId, purpose: "UPGRADE", executionClass: "SYNTHETIC_ONLY",
          providerPaymentId: paymentId, providerSubscriptionId: replacementId, providerPlanId: null, planPriceId: q.destinationPlanPriceId,
          servicePeriodStart: q.periodStart, servicePeriodEnd: q.periodEnd, source: "SYNTHETIC_UPGRADE_DIFFERENTIAL",
          upgrade: { operationId, sourcePlanPriceId: q.sourcePlanPriceId, destinationPlanPriceId: q.destinationPlanPriceId,
            sourcePaymentId: q.sourcePaymentProviderId, reservedCreditMinor: Math.min(q.sourceCreditMinor,q.destinationRemainderMinor),
            differentialMinor: q.payableMinor },
        });
      }
      await client.query(`UPDATE billing_upgrade_synthetic_operations SET status='PAYMENT_CAPTURED',"paymentId"=$3,"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND "leaseToken"=$4 AND "fencingGeneration"=1`, [operationId, actor.organizationId, paymentId, leaseToken]);
      await persistStep("SOURCE_CANCELLATION", { sourceSubscriptionId: q.subscriptionId, cancellation: "SYNTHETIC_SOURCE_RETIRED_AFTER_CAPTURE" });
      await client.query(`UPDATE billing_upgrade_synthetic_operations SET status='SOURCE_CANCELLED',"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND "leaseToken"=$3 AND "fencingGeneration"=1`, [operationId, actor.organizationId, leaseToken]);

      const promoted = await client.query(`UPDATE organization_subscriptions SET "planPriceId"=$4,"razorpaySubscriptionId"=$5,
        version=version+1,"updatedAt"=clock_timestamp() WHERE id=$1 AND "organizationId"=$2 AND version=$3 AND status='ACTIVE' AND "planPriceId"=$6`,
      [q.subscriptionId, actor.organizationId, q.expectedVersion, q.destinationPlanPriceId, replacementId, q.sourcePlanPriceId]);
      if (promoted.rowCount !== 1) throw new SyntheticUpgradeError(409, "SUBSCRIPTION_VERSION_FENCE_REJECTED");
      const organizationPromoted = await client.query(`UPDATE organizations SET "planId"=(SELECT "planId" FROM plan_prices WHERE id=$3),"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "planId"=(SELECT "planId" FROM plan_prices WHERE id=$2) AND status='ACTIVE' AND "deletedAt" IS NULL`,
      [actor.organizationId, q.sourcePlanPriceId, q.destinationPlanPriceId]);
      if (organizationPromoted.rowCount !== 1) throw new SyntheticUpgradeError(409, "ORGANIZATION_ENTITLEMENT_VERSION_FENCE_REJECTED");
      if (reservedMinor > 0) {
        const consumed = await client.query(`UPDATE billing_upgrade_synthetic_credit_reservations SET status='CONSUMED',"consumedAt"=clock_timestamp()
          WHERE "operationId"=$1 AND "organizationId"=$2 AND status='RESERVED'`, [operationId, actor.organizationId]);
        if (consumed.rowCount !== 1) throw new Error("SYNTHETIC_CREDIT_CONSUMPTION_FAILED");
      }
      await client.query(`INSERT INTO subscription_history (id,"subscriptionId","idempotencyKey","fromStatus","toStatus",source,reason,metadata,"occurredAt")
        VALUES ($1,$2,$3,'ACTIVE','ACTIVE','SYNTHETIC_UPGRADE','Synthetic same-interval upward subscription upgrade',$4::jsonb,clock_timestamp())`,
      [randomUUID(), q.subscriptionId, `synthetic-upgrade:${operationId}`, JSON.stringify({ operationId, quoteId: q.quoteId, sourcePlanPriceId: q.sourcePlanPriceId,
        destinationPlanPriceId: q.destinationPlanPriceId, sourcePaymentTransactionId: q.sourcePaymentTransactionId, paymentId,
        replacementSubscriptionId: replacementId, periodStart: q.periodStart, periodEnd: q.periodEnd, renewalAt: q.periodEnd,
        remainingCycles: q.remainingCycles, executionClass: "SYNTHETIC_ONLY", policyVersion })]);
      await client.query(`INSERT INTO billing_upgrade_synthetic_invoice_outbox (id,"organizationId","operationId","invoiceId","idempotencyKey",status)
        VALUES ($1,$2,$3,$4,$5,'PENDING')`, [randomUUID(), actor.organizationId, operationId, invoiceId, `synthetic-invoice:${operationId}`]);
      const finalized = await client.query(`UPDATE billing_upgrade_synthetic_operations SET "invoiceId"=$3,"updatedAt"=clock_timestamp(),"leaseToken"=NULL,"leaseExpiresAt"=NULL
        WHERE id=$1 AND "organizationId"=$2 AND "leaseToken"=$4 AND "fencingGeneration"=1 AND status='SOURCE_CANCELLED'`,
      [operationId, actor.organizationId, invoiceId, leaseToken]);
      if (finalized.rowCount !== 1) throw new Error("SYNTHETIC_OPERATION_FINALIZATION_FENCE_REJECTED");
      await client.query("COMMIT");
      await this.processInvoiceOutbox(10);
      const finalStatus = await this.pool.query<{ status: string }>(`SELECT status FROM billing_upgrade_synthetic_operations WHERE id=$1 AND "organizationId"=$2`, [operationId, actor.organizationId]);
      return { operationId, status: finalStatus.rows[0]?.status ?? "SOURCE_CANCELLED", replacementSubscriptionId: replacementId, paymentId, invoiceId, executionClass: "SYNTHETIC_ONLY", replayed: false };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      const code = (error as { code?: string })?.code;
      if (code === "40001" || code === "23505") {
        const replay = await this.pool.query<{ id: string; status: string; replacementSubscriptionId: string | null; paymentId: string | null; invoiceId: string | null }>(
          `SELECT id,status,"replacementSubscriptionId","paymentId","invoiceId" FROM billing_upgrade_synthetic_operations
           WHERE "organizationId"=$1 AND "quoteId"=$2 AND "idempotencyKey"=$3 AND "actorUserId"=$4`,
          [actor.organizationId, input.quoteId, input.idempotencyKey, actor.userId]);
        if (replay.rowCount) {
          await this.processInvoiceOutbox(10);
          const recovered = await this.pool.query<{ status: string }>(`SELECT status FROM billing_upgrade_synthetic_operations WHERE id=$1 AND "organizationId"=$2`, [replay.rows[0]!.id, actor.organizationId]);
          return { operationId: replay.rows[0]!.id, status: recovered.rows[0]?.status ?? replay.rows[0]!.status,
            replacementSubscriptionId: replay.rows[0]!.replacementSubscriptionId, paymentId: replay.rows[0]!.paymentId,
            invoiceId: replay.rows[0]!.invoiceId, executionClass: "SYNTHETIC_ONLY", replayed: true, recoveredStatus: recovered.rows[0]?.status };
        }
      }
      throw error;
    }
    finally { client.release(); }
  }

  async status(actor: SyntheticUpgradeActor, operationId: string) {
    this.requireEnabled(actor); await this.assertDisposableDatabase();
    const result = await this.pool.query(`SELECT o.id AS "operationId",o.status,o."replacementSubscriptionId",o."paymentId",o."invoiceId",o."createdAt",o."completedAt",o."executionClass",
      q.snapshot, (SELECT json_agg(json_build_object('step',s.step,'status',s.status) ORDER BY s."createdAt") FROM billing_upgrade_synthetic_provider_steps s WHERE s."operationId"=o.id) AS steps,
      (SELECT status FROM billing_upgrade_synthetic_invoice_outbox i WHERE i."operationId"=o.id) AS "invoiceStatus",
      p.code AS "currentPlanCode",pp.interval::text AS "currentInterval",s."currentPeriodStart" AS "periodStart",
      s."currentPeriodEnd" AS "renewalAt",s.version AS "subscriptionVersion"
      FROM billing_upgrade_synthetic_operations o JOIN billing_upgrade_synthetic_quotes q ON q.id=o."quoteId" AND q."organizationId"=o."organizationId"
      JOIN organization_subscriptions s ON s.id=o."subscriptionId" AND s."organizationId"=o."organizationId"
      JOIN plan_prices pp ON pp.id=s."planPriceId" JOIN plans p ON p.id=pp."planId"
      WHERE o.id=$1 AND o."organizationId"=$2`, [operationId, actor.organizationId]);
    if (!result.rowCount) throw new SyntheticUpgradeError(404, "SYNTHETIC_UPGRADE_OPERATION_NOT_FOUND");
    return result.rows[0];
  }

  async latest(actor: SyntheticUpgradeActor) {
    this.requireEnabled(actor); await this.assertDisposableDatabase();
    const result = await this.pool.query<{ id: string }>(`SELECT id FROM billing_upgrade_synthetic_operations
      WHERE "organizationId"=$1 AND "actorUserId"=$2 ORDER BY "createdAt" DESC LIMIT 1`, [actor.organizationId, actor.userId]);
    return result.rows[0] ? this.status(actor, result.rows[0].id) : null;
  }

  async processInvoiceOutbox(limit = 25) {
    if (!this.enabled) return { processed: 0, failed: 0 };
    await this.assertDisposableDatabase();
    const client = await this.pool.connect();
    let processed = 0;
    let activeJob: { id: string; organizationId: string } | null = null;
    try {
      await client.query("BEGIN");
      const jobs = await client.query<{ id: string; organizationId: string; operationId: string; invoiceId: string }>(`SELECT id,"organizationId","operationId","invoiceId"
        FROM billing_upgrade_synthetic_invoice_outbox WHERE status IN ('PENDING','FAILED') AND "nextAttemptAt"<=clock_timestamp()
        ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT $1`, [limit]);
      for (const job of jobs.rows) {
        activeJob = job;
        const details = await client.query<{ amountMinor: number; currency: string; paymentId: string | null; quoteId: string; snapshot: Record<string, unknown>; executionClass: UpgradeExecutionClass; policyVersion: string }>(`
          SELECT q."payableMinor" AS "amountMinor",q.currency,o."paymentId",q.id AS "quoteId",q.snapshot,q."executionClass",q."policyVersion"
          FROM billing_upgrade_synthetic_operations o JOIN billing_upgrade_synthetic_quotes q ON q.id=o."quoteId" AND q."organizationId"=o."organizationId"
          WHERE o.id=$1 AND o."organizationId"=$2`, [job.operationId, job.organizationId]);
        const row = details.rows[0]; if (!row) throw new Error("SYNTHETIC_INVOICE_OPERATION_MISSING");
        const documentSnapshot = { invoiceId: job.invoiceId, operationId: job.operationId, quoteId: row.quoteId, paymentId: row.paymentId,
          amountMinor: row.amountMinor, currency: row.currency, executionClass: row.executionClass, policyVersion: row.policyVersion };
        const hash = createHash("sha256").update(JSON.stringify(documentSnapshot)).digest("hex");
        await client.query(`INSERT INTO billing_upgrade_synthetic_invoice_ledger
          (id,"organizationId","operationId","invoiceId","paymentId","amountMinor",currency,"documentHash","issuedAt","syntheticOnly",snapshot)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp(),TRUE,$9::jsonb) ON CONFLICT ("invoiceId") DO NOTHING`,
        [randomUUID(), job.organizationId, job.operationId, job.invoiceId, row.paymentId, row.amountMinor, row.currency, hash, JSON.stringify(documentSnapshot)]);
        const done = await client.query(`UPDATE billing_upgrade_synthetic_invoice_outbox SET status='COMPLETED',attempts=attempts+1,"completedAt"=clock_timestamp(),"lastErrorCode"=NULL
          WHERE id=$1 AND "organizationId"=$2 AND status IN ('PENDING','FAILED')`, [job.id, job.organizationId]);
        if (done.rowCount === 1) await client.query(`UPDATE billing_upgrade_synthetic_operations SET status='COMPLETED',"completedAt"=clock_timestamp(),"updatedAt"=clock_timestamp()
          WHERE id=$1 AND "organizationId"=$2 AND "invoiceId"=$3 AND status IN ('SOURCE_CANCELLED','PAYMENT_CAPTURED') AND "executionClass"=$4`,
        [job.operationId, job.organizationId, job.invoiceId, row.executionClass]);
        if (done.rowCount === 1) processed += 1;
        activeJob = null;
      }
      await client.query("COMMIT");
      return { processed, failed: 0 };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if (activeJob) {
        const code = String((error as { code?: string })?.code ?? "SYNTHETIC_INVOICE_PROCESSING_FAILED").slice(0, 100);
        await this.pool.query(`UPDATE billing_upgrade_synthetic_invoice_outbox SET status='FAILED',attempts=attempts+1,
          "lastErrorCode"=$3,"nextAttemptAt"=clock_timestamp()+LEAST(interval '1 hour',interval '5 seconds'*power(2,LEAST(attempts,10)))
          WHERE id=$1 AND "organizationId"=$2 AND status IN ('PENDING','FAILED')`, [activeJob.id, activeJob.organizationId, code]).catch(() => undefined);
      }
      throw error;
    }
    finally { client.release(); }
  }

  private quoteView(row: { id: string; quoteFingerprint: string; snapshot: Record<string, unknown>; expiresAt: Date }) {
    return { id: row.id, quoteFingerprint: row.quoteFingerprint, snapshot: row.snapshot, expiresAt: row.expiresAt,
      executionClass: (row.snapshot.executionClass as UpgradeExecutionClass | undefined) ?? "SYNTHETIC_ONLY", consentRequired: true, replayed: true };
  }

  private async loadSource(client: PoolClient, organizationId: string, lock: boolean, destinationPlanCode: string, executionClass: UpgradeExecutionClass = "SYNTHETIC_ONLY", destinationInterval?: "MONTH" | "YEAR") {
    const result = await client.query<any>(`SELECT s.id AS "subscriptionId",s.version,s."planPriceId" AS "sourcePriceId",s."razorpaySubscriptionId" AS "sourceProviderSubscriptionId",
      s."currentPeriodStart" AS "periodStart",s."currentPeriodEnd" AS "periodEnd",clock_timestamp() AS now,
      p.code AS "planCode",source.interval::text AS interval,source.currency,source."amountMinor" AS "sourceCatalogAmountMinor",source."taxPolicy" AS "sourceTaxPolicy",
      dest.id AS "destinationPriceId",dest."amountMinor" AS "destinationAmountMinor",dest."taxPolicy" AS "destinationTaxPolicy",dest.interval::text AS "destinationInterval",
      payment.id AS "sourcePaymentTransactionId",payment."razorpayPaymentId" AS "sourceProviderPaymentId",
      source."amountMinor" AS "sourcePaymentAmountMinor",
      COALESCE(payment."providerCapturedAt",payment."providerCreatedAt",payment."createdAt",s."currentPeriodStart") AS "sourceCapturedAt"
      FROM organization_subscriptions s JOIN plan_prices source ON source.id=s."planPriceId" JOIN plans p ON p.id=source."planId"
      JOIN LATERAL (SELECT d.id,d.interval,d."amountMinor",d."taxPolicy" FROM plan_prices d JOIN plans dp ON dp.id=d."planId" WHERE dp.code=$2 AND dp."isActive"=TRUE AND dp."isInternal"=FALSE
        AND ((p.code='BASIC' AND dp.code IN ('BUSINESS','ENTERPRISE')) OR (p.code='BUSINESS' AND dp.code='ENTERPRISE')
          OR (p.code=dp.code AND source.interval='MONTH' AND d.interval='YEAR'))
        AND d.interval=COALESCE($4::"BillingInterval",source.interval) AND d.currency='INR' AND d."isApproved"=TRUE AND d."effectiveFrom"<=clock_timestamp()
        AND (d."effectiveUntil" IS NULL OR d."effectiveUntil">clock_timestamp()) ORDER BY d."effectiveFrom" DESC LIMIT 1) dest ON TRUE
      JOIN LATERAL (SELECT pt.id,pt."razorpayPaymentId",pt."amountMinor",pt."providerCapturedAt",pt."providerCreatedAt",pt."createdAt",pt.currency,pt."providerPayload"
        FROM payment_transactions pt WHERE pt."organizationId"=s."organizationId" AND pt."subscriptionId"=s.id AND pt.status='SUCCEEDED'
          AND pt.currency=source.currency
          AND (pt."amountMinor"=source."amountMinor" OR EXISTS (
            SELECT 1 FROM billing_upgrade_synthetic_operations op
            JOIN billing_upgrade_synthetic_quotes uq ON uq.id=op."quoteId" AND uq."organizationId"=op."organizationId"
            WHERE op."organizationId"=s."organizationId" AND op."subscriptionId"=s.id
              AND op."paymentId"=pt."razorpayPaymentId" AND op.status IN ('SOURCE_CANCELLED','COMPLETED')
              AND uq."destinationPlanPriceId"=s."planPriceId"
          ))
          AND pt."razorpayPaymentId" ~ '^pay_[A-Za-z0-9]+$'
          AND ($3 IN ('RAZORPAY_ADAPTER_MOCK','RAZORPAY_TEST_MODE') OR pt."providerPayload"->>'syntheticOnly'='true') AND pt."providerPayload"->>'status'='captured'
          AND (NULLIF(pt."providerPayload"->>'subscription_id','') IS NULL OR pt."providerPayload"->>'subscription_id'=s."razorpaySubscriptionId")
          AND COALESCE(pt."providerCapturedAt",pt."providerCreatedAt",pt."createdAt")>=s."currentPeriodStart"-INTERVAL '24 hours'
          AND COALESCE(pt."providerCapturedAt",pt."providerCreatedAt",pt."createdAt")<s."currentPeriodEnd"
          AND COALESCE(NULLIF(pt."providerPayload"->>'amount_refunded','')::bigint,0)=0
          AND COALESCE(pt."providerPayload"->>'refund_status','none') IN ('none','')
          AND COALESCE(pt."providerPayload"->>'dispute_status','none') IN ('none','')
        ORDER BY pt."providerCapturedAt" DESC LIMIT 1) payment ON TRUE
      WHERE s."organizationId"=$1 AND s.status IN ('ACTIVE','SCHEDULED_CANCELLATION') AND s."currentPeriodStart"<=clock_timestamp() AND s."currentPeriodEnd">clock_timestamp()
        AND source."isApproved"=TRUE AND source."effectiveFrom"<=clock_timestamp() AND (source."effectiveUntil" IS NULL OR source."effectiveUntil">clock_timestamp())
      ${lock ? "FOR UPDATE OF s" : ""} LIMIT 1`, [organizationId, destinationPlanCode, executionClass, destinationInterval ?? null]);
    return result.rows[0] ?? null;
  }

  private requireEnabled(actor: SyntheticUpgradeActor) { this.assertActor(actor); if (!this.enabled) throw new SyntheticUpgradeError(404, "SYNTHETIC_UPGRADE_EXECUTION_DISABLED"); }
  private assertActor(actor: SyntheticUpgradeActor) { if (!actor?.organizationId?.trim() || !actor?.userId?.trim()) throw new SyntheticUpgradeError(401, "AUTHENTICATED_BUYER_REQUIRED"); }

  async assertDisposableDatabase() {
    // Actual Razorpay Test Mode operations are safe to exercise against the
    // configured non-production app database; credentials are explicitly
    // Test Mode and production is categorically excluded. Local synthetic and
    // mock provider writes remain confined to the disposable database policy.
    if (this.enabled && this.executionClass === "RAZORPAY_TEST_MODE" && isBuyerRazorpayTestUpgradeEnabled()) return;
    if (!this.enabled || process.env.NODE_ENV === "production" || process.env.BIDMI_TEST_TARGET_KIND !== "DISPOSABLE_POSTGRES_CLUSTER") throw new SyntheticUpgradeError(404, "SYNTHETIC_UPGRADE_EXECUTION_DISABLED");
    const result = await this.pool.query<{ db: string; user: string; host: string | null; port: number; systemId: string; marker: string | null }>(`SELECT current_database() AS db,current_user AS user,
      inet_server_addr()::text AS host,inet_server_port() AS port,(SELECT system_identifier::text FROM pg_control_system()) AS "systemId",
      current_setting('bidmi.test_instance',true) AS marker`);
    const identity = result.rows[0];
    if (!identity || identity.db !== process.env.BIDMI_TEST_EXPECTED_DATABASE || identity.user !== process.env.BIDMI_TEST_EXPECTED_USER ||
        Number(identity.port) !== Number(process.env.BIDMI_TEST_EXPECTED_PORT) || identity.systemId !== process.env.BIDMI_TEST_EXPECTED_SYSTEM_ID ||
        !identity.marker || identity.marker !== process.env.BIDMI_TEST_INSTANCE_ID ||
        !["127.0.0.1", "::1"].includes((identity.host ?? "").replace(/^::ffff:/, "").replace(/\/(?:32|128)$/, ""))) {
      throw new SyntheticUpgradeError(404, "SYNTHETIC_UPGRADE_DISPOSABLE_DATABASE_IDENTITY_MISMATCH");
    }
  }
}

/** A completed synthetic operation may support entitlement only while the actual
 * connection still proves it is the explicitly guarded disposable cluster. */
export async function hasCompletedSyntheticUpgradeEntitlement(pool: Pool, organizationId: string, subscriptionId: string, planPriceId: string): Promise<boolean> {
  // This proof is also used by the external Razorpay Test Mode upgrade path.
  // Keep it confined to a disposable loopback test database, and never let a
  // Test Mode payment grant an entitlement in production or a live runtime.
  const env = process.env;
  const externalTestModeAllowed = isBuyerRazorpayTestUpgradeEnabled(env);
  if (!isCompletedUpgradeEntitlementRuntimeAllowed(env) && !isSyntheticUpgradeExecutionConfigured(env) && !externalTestModeAllowed) return false;
  const service = new SyntheticUpgradeVerticalSliceService(pool, true, externalTestModeAllowed ? "RAZORPAY_TEST_MODE" : "SYNTHETIC_ONLY");
  await service.assertDisposableDatabase();
  const result = await pool.query<{
    executionClass: UpgradeExecutionClass;
    sourceInterval: string;
    remainingCycles: number;
    replacementSubscriptionId: string | null;
    providerSubscriptionId: string | null;
  }>(`SELECT o."executionClass",q.snapshot->>'sourceInterval' AS "sourceInterval",q."remainingCycles",
      o."replacementSubscriptionId",s."razorpaySubscriptionId" AS "providerSubscriptionId"
    FROM billing_upgrade_synthetic_operations o
    JOIN billing_upgrade_synthetic_quotes q ON q.id=o."quoteId" AND q."organizationId"=o."organizationId"
    JOIN organization_subscriptions s ON s.id=o."subscriptionId" AND s."organizationId"=o."organizationId"
    WHERE o."organizationId"=$1 AND o."subscriptionId"=$2 AND s."planPriceId"=$3
      AND o.status IN ('SOURCE_CANCELLED','COMPLETED') AND o."executionClass" IN ('SYNTHETIC_ONLY','RAZORPAY_ADAPTER_MOCK','RAZORPAY_TEST_MODE')
      AND q."executionClass"=o."executionClass"
      AND q."destinationPlanPriceId"=s."planPriceId" AND q."periodStart"=s."currentPeriodStart" AND q."periodEnd"=s."currentPeriodEnd"
      AND ((LEAST(q."sourceCreditMinor",q."destinationRemainderMinor")=0 AND NOT EXISTS
          (SELECT 1 FROM billing_upgrade_synthetic_credit_reservations c WHERE c."operationId"=o.id))
        OR EXISTS (SELECT 1 FROM billing_upgrade_synthetic_credit_reservations c WHERE c."operationId"=o.id AND c.status='CONSUMED'
          AND c."amountMinor"=LEAST(q."sourceCreditMinor",q."destinationRemainderMinor")))
      AND ((q."payableMinor"=0 AND o."paymentId" IS NULL AND NOT EXISTS
          (SELECT 1 FROM billing_upgrade_synthetic_payments p WHERE p."operationId"=o.id))
        OR (q."payableMinor">0 AND (
          (o."executionClass"='RAZORPAY_TEST_MODE' AND EXISTS (
            SELECT 1 FROM payment_transactions pt
            WHERE pt."organizationId"=o."organizationId" AND pt."subscriptionId"=o."subscriptionId"
              AND pt."razorpayPaymentId"=o."paymentId" AND pt."razorpayPaymentId" LIKE 'pay_%'
              AND pt.status='SUCCEEDED' AND pt."amountMinor"=q."payableMinor" AND pt.currency=q.currency
              AND pt."providerPayload"->>'executionClass'='RAZORPAY_TEST_MODE'
              AND pt."providerPayload"->>'operationId'=o.id
              AND pt."providerPayload"->>'status'='captured'
              AND pt."providerCapturedAt" IS NOT NULL
              AND (
                (q.snapshot->>'collectionStrategy'='ONE_RAZORPAY_SUBSCRIPTION_CHECKOUT_WITH_UPFRONT_DIFFERENTIAL'
                  AND pt."providerPayload"->>'subscription_id'=o."replacementSubscriptionId"
                  AND NULLIF(pt."providerPayload"->>'invoice_id','') IS NOT NULL
                  AND pt."providerPayload"->>'invoice_status'='paid')
                OR (q.snapshot->>'collectionStrategy'<>'ONE_RAZORPAY_SUBSCRIPTION_CHECKOUT_WITH_UPFRONT_DIFFERENTIAL'
                  AND pt."providerPayload"->>'order_id'=o."orderId")
              )
          ))
          OR (o."executionClass"<>'RAZORPAY_TEST_MODE' AND EXISTS (
            SELECT 1 FROM billing_upgrade_synthetic_payments p
            JOIN payment_transactions pt ON pt."razorpayPaymentId"=p."providerPaymentId" AND pt."organizationId"=p."organizationId"
            WHERE p."operationId"=o.id AND p."syntheticOnly"=TRUE AND p.status='CAPTURED' AND p."amountMinor"=q."payableMinor"
              AND p.currency=q.currency AND pt.status='SUCCEEDED' AND pt."amountMinor"=q."payableMinor" AND pt.currency=q.currency
              AND pt."providerPayload"->>'executionClass'=o."executionClass" AND pt."providerPayload"->>'operationId'=o.id
              AND pt."providerCapturedAt" IS NOT NULL
              AND (o."executionClass"='SYNTHETIC_ONLY' OR (
                o."executionClass"='RAZORPAY_ADAPTER_MOCK' AND pt."razorpayPaymentId" LIKE 'pay_%'
                AND pt."providerPayload"->>'status'='captured' AND (
                  (q.snapshot->>'collectionStrategy'='ONE_RAZORPAY_SUBSCRIPTION_CHECKOUT_WITH_UPFRONT_DIFFERENTIAL'
                    AND pt."providerPayload"->>'subscription_id'=o."replacementSubscriptionId"
                    AND NULLIF(pt."providerPayload"->>'invoice_id','') IS NOT NULL
                    AND pt."providerPayload"->>'invoice_status'='paid')
                  OR (q.snapshot->>'collectionStrategy'<>'ONE_RAZORPAY_SUBSCRIPTION_CHECKOUT_WITH_UPFRONT_DIFFERENTIAL'
                    AND pt."providerPayload"->>'order_id'=o."orderId")
                )
              ))
          ))
        )))
    LIMIT 1`, [organizationId, subscriptionId, planPriceId]);
  const proof = result.rows[0];
  return Boolean(proof && isCompletedUpgradeProviderBindingValid(proof));
}

/**
 * Allow entitlement proof in either a verified external Razorpay Test Mode
 * runtime or the repository's explicitly isolated loopback fake-provider
 * runtime. A local synthetic key is never treated as an external Razorpay key.
 */
export function isCompletedUpgradeEntitlementRuntimeAllowed(env: NodeJS.ProcessEnv): boolean {
  if (env.NODE_ENV === "production" || env.BILLING_MODE !== "test" || env.BILLING_PROVIDER_MODE === "razorpay_live" ||
      env.BIDMI_TEST_TARGET_KIND !== "DISPOSABLE_POSTGRES_CLUSTER") return false;
  try {
    const database = new URL(env.DATABASE_URL ?? "");
    const databaseName = decodeURIComponent(database.pathname.slice(1));
    if (database.protocol !== "postgresql:" || !["127.0.0.1", "localhost", "::1"].includes(database.hostname) ||
        !/^bidmi_test_[a-z0-9_]+$/i.test(databaseName) ||
        env.BIDMI_TEST_EXPECTED_DATABASE !== databaseName || env.BIDMI_TEST_EXPECTED_PORT !== database.port ||
        !env.BIDMI_TEST_EXPECTED_USER || !env.BIDMI_TEST_EXPECTED_SYSTEM_ID || !env.BIDMI_TEST_INSTANCE_ID) return false;

    const keyClass = classifyRazorpayKeyId(env.RAZORPAY_KEY_ID ?? "");
    if (keyClass === "EXTERNAL_TEST") return true;
    if (keyClass !== "LOCAL_SYNTHETIC_TEST" || env.BIDMI_LOCAL_BILLING_FAKE_PROVIDER !== "enabled" ||
        env.BIDMI_RAZORPAY_ADAPTER_MOCK_ENABLED !== "true") return false;

    const provider = new URL(env.BIDMI_LOCAL_BILLING_FAKE_PROVIDER_URL ?? "");
    return provider.protocol === "http:" && ["127.0.0.1", "localhost", "::1"].includes(provider.hostname) &&
      Boolean(provider.port) && provider.port === env.BIDMI_TEST_FAKE_PROVIDER_PORT && provider.pathname === "/v1" &&
      !provider.username && !provider.password && !provider.search && !provider.hash;
  } catch { return false; }
}

/** Monthly replacements must match the current provider ID. Annual end-of-term
 * upgrades intentionally keep the original provider subscription and create no
 * replacement mandate; their zero remaining cycles are part of the quote proof. */
export function isCompletedUpgradeProviderBindingValid(input: {
  executionClass: UpgradeExecutionClass;
  sourceInterval: string;
  remainingCycles: number;
  replacementSubscriptionId: string | null;
  providerSubscriptionId: string | null;
}): boolean {
  if (input.executionClass === "SYNTHETIC_ONLY") return true;
  if (input.sourceInterval === "YEAR" && input.remainingCycles === 0) {
    return input.replacementSubscriptionId === null && Boolean(input.providerSubscriptionId?.trim());
  }
  return Boolean(input.replacementSubscriptionId?.trim() && input.providerSubscriptionId?.trim() &&
    input.replacementSubscriptionId === input.providerSubscriptionId);
}
