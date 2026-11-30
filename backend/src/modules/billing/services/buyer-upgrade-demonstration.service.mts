import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  calculateProposedUpgradeProration,
  PROPOSED_UPGRADE_PRORATION_POLICY,
} from "../domain/upgrade-proration-engine.mts";

export class BuyerUpgradePreparationError extends Error {
  constructor(readonly statusCode: number, message: string) { super(message); this.name = "BuyerUpgradePreparationError"; }
}

export interface BuyerUpgradeActor { organizationId: string; userId: string }
const tierRank: Record<string, number> = { BASIC: 1, BUSINESS: 2, ENTERPRISE: 3 };
export function isSupportedSameIntervalUpgrade(sourcePlanCode: string, destinationPlanCode: string, sourceInterval: string, destinationInterval: string): boolean {
  return sourceInterval === destinationInterval && tierRank[sourcePlanCode] != null && tierRank[destinationPlanCode] != null &&
    tierRank[destinationPlanCode]! > tierRank[sourcePlanCode]! &&
    [["BASIC", "BUSINESS"], ["BASIC", "ENTERPRISE"], ["BUSINESS", "ENTERPRISE"]]
      .some(([source, destination]) => sourcePlanCode === source && destinationPlanCode === destination);
}

/**
 * Buyer-facing, immutable demonstration preparation. It is available only when
 * explicitly enabled in a non-production process. It never collects payment,
 * calls a provider, issues an invoice, consumes credit, or changes entitlements.
 */
export class BuyerUpgradeDemonstrationService {
  constructor(private readonly pool: Pool, private readonly enabled: boolean) {}

  async createQuote(actor: BuyerUpgradeActor, input: { destinationPlanCode: string; interval: "MONTH" | "YEAR"; idempotencyKey: string }) {
    this.assertEnabled(actor);
    if (!input.idempotencyKey.trim()) throw new BuyerUpgradePreparationError(400, "Idempotency-Key is required");
    const context = await this.pool.query<{
      subscriptionId: string; sourcePlanCode: string; sourcePriceId: string; sourceAmountMinor: number;
      destinationPlanCode: string; destinationPriceId: string; destinationAmountMinor: number; currency: string;
      periodStart: Date; periodEnd: Date; quotedAt: Date; cardEligible: boolean;
    }>(`
      SELECT s.id AS "subscriptionId", source_plan.code AS "sourcePlanCode", source_price.id AS "sourcePriceId",
        source_price."amountMinor" AS "sourceAmountMinor", target_plan.code AS "destinationPlanCode",
        target_price.id AS "destinationPriceId", target_price."amountMinor" AS "destinationAmountMinor",
        target_price.currency, s."currentPeriodStart" AS "periodStart", s."currentPeriodEnd" AS "periodEnd",
        db_clock.now AS "quotedAt",
        EXISTS (
          SELECT 1 FROM payment_transactions payment
          WHERE payment."organizationId"=s."organizationId" AND payment."subscriptionId"=s.id
            AND payment.status='SUCCEEDED' AND payment."razorpayPaymentId" IS NOT NULL
            AND payment."providerPayload"->>'status'='captured'
            AND payment."providerPayload"->>'method'='card'
            AND payment."providerPayload"->>'subscription_id'=s."razorpaySubscriptionId"
        ) AS "cardEligible"
      FROM organization_subscriptions s
      CROSS JOIN (SELECT clock_timestamp() AS now) db_clock
      JOIN plan_prices source_price ON source_price.id=s."planPriceId"
      JOIN plans source_plan ON source_plan.id=source_price."planId"
      JOIN plan_prices target_price ON target_price."planId"=(SELECT id FROM plans WHERE code=$2 AND "isActive"=TRUE LIMIT 1)
        AND target_price.interval=$3::"BillingInterval" AND target_price.currency=source_price.currency
        AND target_price."isApproved"=TRUE AND target_price."effectiveFrom"<=db_clock.now
        AND (target_price."effectiveUntil" IS NULL OR target_price."effectiveUntil">db_clock.now)
      JOIN plans target_plan ON target_plan.id=target_price."planId"
      WHERE s."organizationId"=$1 AND s.status='ACTIVE'
        AND s."currentPeriodStart" IS NOT NULL AND s."currentPeriodEnd" IS NOT NULL
        AND s."currentPeriodStart"<=db_clock.now AND s."currentPeriodEnd">db_clock.now
        AND source_price.interval=target_price.interval
      ORDER BY target_price."effectiveFrom" DESC LIMIT 1`,
    [actor.organizationId, input.destinationPlanCode, input.interval]);
    const row = context.rows[0];
    if (!row) throw new BuyerUpgradePreparationError(409, "An active paid subscription and approved same-interval destination catalog entry are required");
    if (!isSupportedSameIntervalUpgrade(row.sourcePlanCode, row.destinationPlanCode, input.interval, input.interval)) {
      throw new BuyerUpgradePreparationError(409, "Only Basic to Business/Enterprise and Business to Enterprise upgrades are supported");
    }
    if (!row.cardEligible) throw new BuyerUpgradePreparationError(409, "Card-authorized subscription evidence is unavailable; upgrade eligibility cannot be confirmed");

    // This is a catalog-based demonstration only. No payment transaction is
    // attributed to this cycle and the result cannot authorize a charge.
    const calculation = calculateProposedUpgradeProration({
      eligibleSourcePaidMinor: row.sourceAmountMinor,
      destinationPeriodPriceMinor: row.destinationAmountMinor,
      providerPeriodStart: row.periodStart,
      providerPeriodEnd: row.periodEnd,
      quoteInstant: row.quotedAt,
    });
    const expiresAt = new Date(row.quotedAt.getTime() + 10 * 60_000);
    const snapshot = {
      demonstrationOnly: true,
      sourceValueBasis: "CATALOG_REFERENCE_NOT_PAYMENT_EVIDENCE",
      creditVerified: false,
      paymentAuthorizationAvailable: false,
      providerMutationAvailable: false,
      entitlementActivationAvailable: false,
      taxBasis: "UNRESOLVED",
      nextRenewal: "NOT_ESTIMATED",
      calculation,
    };
    const fingerprint = createHash("sha256").update(JSON.stringify({
      organizationId: actor.organizationId, subscriptionId: row.subscriptionId,
      sourcePriceId: row.sourcePriceId, destinationPriceId: row.destinationPriceId,
      interval: input.interval, amount: row.destinationAmountMinor,
      periodStart: row.periodStart.toISOString(), periodEnd: row.periodEnd.toISOString(),
      policyVersion: PROPOSED_UPGRADE_PRORATION_POLICY.version,
    })).digest("hex");
    const id = randomUUID();
    const inserted = await this.pool.query<{ id: string }>(`
      INSERT INTO billing_upgrade_quotes (
        id,"organizationId","subscriptionId","sourcePlanPriceId","destinationPlanPriceId","idempotencyKey",
        "requestFingerprint","policyVersion","catalogVersion",currency,"sourcePeriodStart","sourcePeriodEnd",
        "quotedAt","expiresAt","sourcePaidAmountMinor","sourceUnusedValueMinor","destinationPeriodMinor",
        "destinationRemainderMinor","proposedDifferenceMinor","proposedPayableMinor","snapshot",
        authoritative,chargeable,status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::jsonb,FALSE,FALSE,'DEMONSTRATION')
      ON CONFLICT ("organizationId","idempotencyKey") DO NOTHING RETURNING id`, [
      id, actor.organizationId, row.subscriptionId, row.sourcePriceId, row.destinationPriceId,
      input.idempotencyKey, fingerprint, PROPOSED_UPGRADE_PRORATION_POLICY.version,
      `catalog:${row.destinationPriceId}`, row.currency, row.periodStart, row.periodEnd, row.quotedAt, expiresAt,
      row.sourceAmountMinor, calculation.unusedSourceMinor, row.destinationAmountMinor,
      calculation.destinationRemainderMinor, calculation.proposedDifferenceMinor, calculation.proposedPayableMinor,
      JSON.stringify(snapshot),
    ]);
    if (inserted.rowCount !== 1) {
      const prior = await this.pool.query<{ id: string; requestFingerprint: string; snapshot: Record<string, unknown>; expiresAt: Date; quotedAt: Date; sourceUnusedValueMinor: number; destinationRemainderMinor: number; proposedDifferenceMinor: number; proposedPayableMinor: number }>(
        `SELECT id,"requestFingerprint",snapshot,"expiresAt","quotedAt","sourceUnusedValueMinor","destinationRemainderMinor","proposedDifferenceMinor","proposedPayableMinor"
         FROM billing_upgrade_quotes WHERE "organizationId"=$1 AND "idempotencyKey"=$2`,
        [actor.organizationId, input.idempotencyKey]);
      if (prior.rows[0]?.requestFingerprint !== fingerprint) throw new BuyerUpgradePreparationError(409, "Quote idempotency key was reused with different subscription or catalog details");
      const saved = prior.rows[0]!;
      return {
        id: saved.id, demonstrationOnly: true as const, authoritative: false as const, chargeable: false as const,
        sourcePlanCode: row.sourcePlanCode, destinationPlanCode: row.destinationPlanCode, interval: input.interval,
        currency: row.currency, sourceCatalogReferenceMinor: row.sourceAmountMinor, destinationPeriodMinor: row.destinationAmountMinor,
        proposedUnusedCatalogValueMinor: saved.sourceUnusedValueMinor, proposedDestinationRemainderMinor: saved.destinationRemainderMinor,
        proposedDifferenceMinor: saved.proposedDifferenceMinor, proposedPayableMinor: saved.proposedPayableMinor,
        sourceValueBasis: "CATALOG_REFERENCE_NOT_PAYMENT_EVIDENCE" as const, creditVerified: false as const,
        sourcePeriodStart: row.periodStart, sourcePeriodEnd: row.periodEnd, expiresAt: saved.expiresAt,
        fingerprint, tax: { approved: false as const, amountMinor: null }, nextRenewal: null,
        paymentAuthorizationAvailable: false as const, providerMutationAvailable: false as const, entitlementActivationAvailable: false as const,
        warning: "Demonstration only. Amounts are not an approved quote, do not represent verified paid credit, and cannot authorize payment or change entitlements.",
        replayed: true as const,
      };
    }
    return { id, ...this.quoteResponse(row, input, calculation, fingerprint, expiresAt) };
  }

  async recordDemonstrationConsent(actor: BuyerUpgradeActor, input: { quoteId: string; fingerprint: string; acknowledgmentVersion: string; idempotencyKey: string }) {
    this.assertEnabled(actor);
    if (!input.idempotencyKey.trim() || input.acknowledgmentVersion !== "upgrade-demo-ack-v1") throw new BuyerUpgradePreparationError(400, "A valid demonstration acknowledgment and idempotency key are required");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`upgrade-demo-consent:${actor.organizationId}:${input.quoteId}`]);
      const quote = await client.query<{ requestFingerprint: string; expiresAt: Date }>(`
        SELECT "requestFingerprint","expiresAt" FROM billing_upgrade_quotes
        WHERE id=$1 AND "organizationId"=$2 AND status='DEMONSTRATION' AND authoritative=FALSE AND chargeable=FALSE
          AND "expiresAt">clock_timestamp() FOR UPDATE`, [input.quoteId, actor.organizationId]);
      if (!quote.rows[0] || quote.rows[0].requestFingerprint !== input.fingerprint) throw new BuyerUpgradePreparationError(409, "Demonstration quote is missing, expired, or belongs to another organization");
      const priorIntent = await client.query<{ details: Record<string, unknown> }>(`
        SELECT details FROM billing_upgrade_audit_events
        WHERE "organizationId"=$1 AND "quoteId"=$2 AND "eventType"='PREPARATION_INTENT_COMMITTED'
        ORDER BY "occurredAt" LIMIT 1 FOR UPDATE`, [actor.organizationId, input.quoteId]);
      if (priorIntent.rows[0]) {
        const prior = priorIntent.rows[0].details;
        if (prior.actorUserId !== actor.userId || prior.fingerprint !== input.fingerprint) throw new BuyerUpgradePreparationError(409, "This demonstration quote already has a different Buyer acknowledgment");
        await client.query("COMMIT");
        return { operationId: String(prior.operationId), status: "PREPARATION_ONLY" as const, paymentAvailable: false as const, providerMutationAvailable: false as const, entitlementActivationAvailable: false as const, replayed: true as const };
      }
      const operationId = randomUUID();
      const consentKey = `upgrade-demo-consent:${actor.organizationId}:${input.idempotencyKey}`;
      const intentKey = `upgrade-demo-intent:${actor.organizationId}:${input.idempotencyKey}`;
      const consentDetails = { actorUserId: actor.userId, quoteId: input.quoteId, fingerprint: input.fingerprint, acknowledgmentVersion: input.acknowledgmentVersion, demonstrationOnly: true };
      await this.insertAudit(client, actor, input.quoteId, "DEMONSTRATION_CONSENT_RECORDED", consentKey, consentDetails);
      await this.insertAudit(client, actor, input.quoteId, "PREPARATION_INTENT_COMMITTED", intentKey, { ...consentDetails, operationId, status: "PREPARATION_ONLY", paymentCreated: false, providerMutation: false, entitlementActivation: false });
      const replay = await client.query<{ details: Record<string, unknown> }>(
        `SELECT details FROM billing_upgrade_audit_events WHERE "organizationId"=$1 AND "idempotencyKey"=$2`,
        [actor.organizationId, intentKey]);
      const prior = replay.rows[0]?.details;
      if (!prior || prior.quoteId !== input.quoteId || prior.fingerprint !== input.fingerprint || prior.actorUserId !== actor.userId) {
        throw new BuyerUpgradePreparationError(409, "Consent idempotency key conflicts with an earlier acknowledgment");
      }
      await client.query("COMMIT");
      return { operationId: String(prior.operationId), status: "PREPARATION_ONLY" as const, paymentAvailable: false as const, providerMutationAvailable: false as const, entitlementActivationAvailable: false as const };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }

  async getOperationStatus(actor: BuyerUpgradeActor, operationId: string) {
    this.assertEnabled(actor);
    const result = await this.pool.query<{ details: Record<string, unknown>; occurredAt: Date }>(`
      SELECT details,"occurredAt" FROM billing_upgrade_audit_events
      WHERE "organizationId"=$1 AND "eventType"='PREPARATION_INTENT_COMMITTED' AND details->>'operationId'=$2
      ORDER BY "occurredAt" DESC LIMIT 1`, [actor.organizationId, operationId]);
    const record = result.rows[0];
    if (!record) throw new BuyerUpgradePreparationError(404, "Upgrade preparation operation not found");
    return { operationId, status: "PREPARATION_ONLY" as const, demonstrationOnly: true as const, paymentAvailable: false as const, providerMutationAvailable: false as const, entitlementActivationAvailable: false as const, createdAt: record.occurredAt };
  }

  async getLatestOperationStatus(actor: BuyerUpgradeActor) {
    this.assertEnabled(actor);
    const result = await this.pool.query<{ details: Record<string, unknown>; occurredAt: Date }>(`
      SELECT details,"occurredAt" FROM billing_upgrade_audit_events
      WHERE "organizationId"=$1 AND "eventType"='PREPARATION_INTENT_COMMITTED'
      ORDER BY "occurredAt" DESC LIMIT 1`, [actor.organizationId]);
    const record = result.rows[0];
    if (!record) return null;
    return { operationId: String(record.details.operationId), status: "PREPARATION_ONLY" as const, demonstrationOnly: true as const,
      paymentAvailable: false as const, providerMutationAvailable: false as const, entitlementActivationAvailable: false as const, createdAt: record.occurredAt };
  }

  private async insertAudit(client: PoolClient, actor: BuyerUpgradeActor, quoteId: string, eventType: string, idempotencyKey: string, details: Record<string, unknown>) {
    await client.query(`INSERT INTO billing_upgrade_audit_events (id,"organizationId","quoteId","eventType","actorUserId","idempotencyKey",details)
      VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb) ON CONFLICT ("idempotencyKey") DO NOTHING`,
    [randomUUID(), actor.organizationId, quoteId, eventType, actor.userId, idempotencyKey, JSON.stringify(details)]);
  }

  private assertEnabled(actor: BuyerUpgradeActor) {
    if (!actor.organizationId?.trim() || !actor.userId?.trim()) throw new BuyerUpgradePreparationError(401, "Authenticated Buyer organization is required");
    if (!this.enabled) throw new BuyerUpgradePreparationError(404, "Demonstration-only automatic upgrade preparation is disabled");
  }

  private quoteResponse(row: { sourcePlanCode: string; destinationPlanCode: string; currency: string; sourceAmountMinor: number; destinationAmountMinor: number; periodStart: Date; periodEnd: Date }, input: { interval: "MONTH" | "YEAR" }, calculation: ReturnType<typeof calculateProposedUpgradeProration>, fingerprint: string, expiresAt: Date) {
    return {
      demonstrationOnly: true as const, authoritative: false as const, chargeable: false as const,
      sourcePlanCode: row.sourcePlanCode, destinationPlanCode: row.destinationPlanCode, interval: input.interval,
      currency: row.currency, sourceCatalogReferenceMinor: row.sourceAmountMinor,
      destinationPeriodMinor: row.destinationAmountMinor, proposedUnusedCatalogValueMinor: calculation.unusedSourceMinor,
      proposedDestinationRemainderMinor: calculation.destinationRemainderMinor,
      proposedDifferenceMinor: calculation.proposedDifferenceMinor, proposedPayableMinor: calculation.proposedPayableMinor,
      sourceValueBasis: "CATALOG_REFERENCE_NOT_PAYMENT_EVIDENCE" as const, creditVerified: false as const,
      sourcePeriodStart: row.periodStart, sourcePeriodEnd: row.periodEnd, expiresAt, fingerprint,
      tax: { approved: false as const, amountMinor: null }, nextRenewal: null,
      paymentAuthorizationAvailable: false as const, providerMutationAvailable: false as const, entitlementActivationAvailable: false as const,
      warning: "Demonstration only. Amounts are not an approved quote, do not represent verified paid credit, and cannot authorize payment or change entitlements.",
    };
  }
}

export function isUpgradeDemonstrationApiEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV === "production" || env.BILLING_MODE === "live" ||
      env.BIDMI_AUTOMATIC_UPGRADE_DEMO_API_ENABLED !== "true" ||
      env.BIDMI_UPGRADE_DEMO_DATABASE_CONFIRMED !== "DISPOSABLE_POSTGRES_ONLY" ||
      env.BILLING_PLAN_CHANGE_EXECUTION_ENABLED === "true") return false;
  try {
    const database = new URL(env.DATABASE_URL ?? "");
    const databaseName = decodeURIComponent(database.pathname.slice(1));
    return ["127.0.0.1", "localhost", "::1"].includes(database.hostname) &&
      /^bidmi_(?:test_|upgrade_demo_)[a-z0-9_]+$/i.test(databaseName);
  } catch { return false; }
}
