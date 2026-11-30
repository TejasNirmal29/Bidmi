import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  calculateProposedUpgradeProration,
  PROPOSED_UPGRADE_PRORATION_POLICY,
  type ProposedUpgradeProration,
} from "../domain/upgrade-proration-engine.mts";

export const DISABLED_UPGRADE_LEDGER_GATES = Object.freeze({
  demonstrationQuotePersistence: false,
  verifiedPaymentAttribution: false,
  creditReservation: false,
  authoritativeQuote: false,
  paymentCreation: false,
  providerMutation: false,
  invoiceIssuance: false,
});

export interface UpgradeLedgerGates {
  demonstrationQuotePersistence: boolean;
  verifiedPaymentAttribution: boolean;
  creditReservation: boolean;
  authoritativeQuote: boolean;
  paymentCreation: boolean;
  providerMutation: boolean;
  invoiceIssuance: boolean;
}

export interface AuthenticatedBillingActor {
  userId: string;
  organizationId: string;
}

export interface DemonstrationQuoteInput {
  syntheticFixtureId: string;
  subscriptionId: string;
  planChangeRequestId?: string | null;
  sourcePlanPriceId: string;
  destinationPlanPriceId: string;
  quoteIdempotencyKey: string;
  quoteInstant: Date;
  expiresAt: Date;
  catalogVersion: string;
  sourcePeriodStart: Date;
  sourcePeriodEnd: Date;
  eligibleSourcePaidMinor: number;
  destinationPeriodPriceMinor: number;
}

export interface VerifiedSourcePaymentEvidence {
  provider: "RAZORPAY";
  organizationId: string;
  subscriptionId: string;
  paymentTransactionId: string;
  paymentStatus: "CAPTURED";
  refundStatus: "NONE" | "PARTIAL" | "FULL";
  disputeStatus: "NONE" | "OPEN" | "WON" | "LOST";
  eligibleAmountMinor: number;
  currency: string;
  capturedAt: Date;
  evidenceSource: string;
  evidenceSnapshot: Record<string, unknown>;
}

export interface UpgradeQuoteLedgerRepository {
  createDemonstrationQuote(input: {
    id: string;
    actor: AuthenticatedBillingActor;
    quote: DemonstrationQuoteInput;
    calculation: ProposedUpgradeProration;
    requestFingerprint: string;
  }): Promise<{ id: string; status: "DEMONSTRATION"; authoritative: false; chargeable: false }>;
  insertVerifiedAttribution(input: { id: string; actor: AuthenticatedBillingActor; quoteId: string; evidence: VerifiedSourcePaymentEvidence }): Promise<void>;
  reserveCredit(input: { id: string; actor: AuthenticatedBillingActor; quoteId: string; attributionId: string; amountMinor: number; currency: string; idempotencyKey: string }): Promise<{ id: string; status: "RESERVED" | "CONSUMED" | "RELEASED" }>;
  transitionReservation(input: { actor: AuthenticatedBillingActor; reservationId: string; to: "CONSUMED" | "RELEASED"; at: Date }): Promise<boolean>;
}

export interface SourcePaymentEvidenceVerifier {
  verify(input: { actor: AuthenticatedBillingActor; quoteId: string; paymentTransactionId: string }): Promise<VerifiedSourcePaymentEvidence | null>;
}

export class UpgradeLedgerDisabledError extends Error {
  constructor(action: string) {
    super(`BIDMI_UPGRADE_${action.toUpperCase()}_DISABLED`);
    this.name = "UpgradeLedgerDisabledError";
  }
}

/**
 * Fail-closed service seam. This checkout has no runtime/API wiring for this
 * service. Its default gates are literals false; tests may inject gates and a
 * fake repository. There is deliberately no provider or invoice port here.
 */
export class UpgradeQuoteLedgerService {
  constructor(
    private readonly repository: UpgradeQuoteLedgerRepository,
    private readonly evidenceVerifier: SourcePaymentEvidenceVerifier,
    private readonly gates: UpgradeLedgerGates = DISABLED_UPGRADE_LEDGER_GATES,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async createDemonstrationQuote(actor: AuthenticatedBillingActor, input: DemonstrationQuoteInput) {
    if (!this.gates.demonstrationQuotePersistence) throw new UpgradeLedgerDisabledError("demonstration quote persistence");
    assertActor(actor);
    if (!input.syntheticFixtureId.trim() || !input.quoteIdempotencyKey.trim() || !input.catalogVersion.trim()) throw new Error("SYNTHETIC_FIXTURE_AND_IDEMPOTENCY_REQUIRED");
    const now = this.now();
    if (input.expiresAt <= now || input.quoteInstant > now || input.expiresAt <= input.quoteInstant) throw new Error("QUOTE_TIME_WINDOW_INVALID");
    const calculation = calculateProposedUpgradeProration({
      eligibleSourcePaidMinor: input.eligibleSourcePaidMinor,
      destinationPeriodPriceMinor: input.destinationPeriodPriceMinor,
      providerPeriodStart: input.sourcePeriodStart,
      providerPeriodEnd: input.sourcePeriodEnd,
      quoteInstant: input.quoteInstant,
    });
    const requestFingerprint = createHash("sha256").update(JSON.stringify({
      organizationId: actor.organizationId, syntheticFixtureId: input.syntheticFixtureId,
      subscriptionId: input.subscriptionId, sourcePlanPriceId: input.sourcePlanPriceId,
      destinationPlanPriceId: input.destinationPlanPriceId, catalogVersion: input.catalogVersion,
      planChangeRequestId: input.planChangeRequestId ?? null,
      quoteInstant: input.quoteInstant.toISOString(), expiresAt: input.expiresAt.toISOString(),
      periodStart: input.sourcePeriodStart.toISOString(), periodEnd: input.sourcePeriodEnd.toISOString(),
      sourceAmountMinor: input.eligibleSourcePaidMinor, destinationAmountMinor: input.destinationPeriodPriceMinor,
    })).digest("hex");
    const persisted = await this.repository.createDemonstrationQuote({ id: randomUUID(), actor, quote: input, calculation, requestFingerprint });
    return { ...persisted, calculation, customerVisible: false as const };
  }

  async attributeVerifiedPayment(actor: AuthenticatedBillingActor, quoteId: string, paymentTransactionId: string) {
    if (!this.gates.verifiedPaymentAttribution) throw new UpgradeLedgerDisabledError("verified payment attribution");
    assertActor(actor);
    const evidence = await this.evidenceVerifier.verify({ actor, quoteId, paymentTransactionId });
    if (!evidence || evidence.provider !== "RAZORPAY" || evidence.organizationId !== actor.organizationId ||
        evidence.paymentStatus !== "CAPTURED" || evidence.refundStatus !== "NONE" || evidence.disputeStatus !== "NONE") {
      throw new Error("SOURCE_PAYMENT_EVIDENCE_REJECTED");
    }
    if (!Number.isSafeInteger(evidence.eligibleAmountMinor) || evidence.eligibleAmountMinor <= 0 || !evidence.currency || !evidence.evidenceSource.trim()) {
      throw new Error("SOURCE_PAYMENT_EVIDENCE_INCOMPLETE");
    }
    await this.repository.insertVerifiedAttribution({ id: randomUUID(), actor, quoteId, evidence });
  }

  async reserveCredit(actor: AuthenticatedBillingActor, input: { quoteId: string; attributionId: string; amountMinor: number; currency: string; idempotencyKey: string }) {
    if (!this.gates.creditReservation) throw new UpgradeLedgerDisabledError("credit reservation");
    assertActor(actor);
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0 || !input.idempotencyKey.trim()) throw new Error("INVALID_CREDIT_RESERVATION");
    return this.repository.reserveCredit({ id: randomUUID(), actor, ...input });
  }

  async finalizeReservation(actor: AuthenticatedBillingActor, reservationId: string, to: "CONSUMED" | "RELEASED") {
    if (!this.gates.creditReservation) throw new UpgradeLedgerDisabledError("credit reservation");
    assertActor(actor);
    return this.repository.transitionReservation({ actor, reservationId, to, at: this.now() });
  }
}

function assertActor(actor: AuthenticatedBillingActor): void {
  if (!actor?.userId?.trim() || !actor.organizationId?.trim()) throw new Error("AUTHENTICATED_ORGANIZATION_REQUIRED");
}

/** PostgreSQL implementation. All read/write predicates include actor.organizationId. */
export class PostgresUpgradeQuoteLedgerRepository implements UpgradeQuoteLedgerRepository {
  constructor(private readonly pool: Pool) {}

  async createDemonstrationQuote(input: Parameters<UpgradeQuoteLedgerRepository["createDemonstrationQuote"]>[0]) {
    const { actor, quote, calculation } = input;
    const result = await this.pool.query<{ id: string }>(`
      INSERT INTO billing_upgrade_quotes (
        id, "organizationId", "subscriptionId", "planChangeRequestId", "sourcePlanPriceId", "destinationPlanPriceId",
        "idempotencyKey", "requestFingerprint", "policyVersion", "catalogVersion", currency, "sourcePeriodStart",
        "sourcePeriodEnd", "quotedAt", "expiresAt", "sourcePaidAmountMinor", "sourceUnusedValueMinor",
        "destinationPeriodMinor", "destinationRemainderMinor", "proposedDifferenceMinor",
        "proposedPayableMinor", "snapshot", "authoritative", chargeable, status
      )
      SELECT $1, s."organizationId", s.id, $21, source.id, target.id, $4, $5, $6, $7, 'INR', $8, $9, $10, $11,
        $12, $13, target."amountMinor", $14, $15, $16, $17::jsonb, FALSE, FALSE, 'DEMONSTRATION'
      FROM organization_subscriptions s
      JOIN plan_prices source ON source.id = s."planPriceId"
      JOIN plan_prices target ON target.id = $3 AND target.interval = source.interval
      WHERE s.id = $2 AND s."organizationId" = $18 AND source.id = $19
        AND s.status = 'ACTIVE' AND s."currentPeriodStart" = $8 AND s."currentPeriodEnd" = $9
        AND source."amountMinor" = $12 AND target."amountMinor" = $20
        AND ($21::text IS NULL OR EXISTS (
          SELECT 1 FROM subscription_plan_change_requests r WHERE r.id = $21
            AND r."organizationId" = s."organizationId" AND r."subscriptionId" = s.id
            AND r."fromPlanPriceId" = source.id AND r."toPlanPriceId" = target.id AND r.status = 'REQUESTED'
        ))
      ON CONFLICT ("organizationId", "idempotencyKey") DO NOTHING
      RETURNING id`, [
      input.id, quote.subscriptionId, quote.destinationPlanPriceId, quote.quoteIdempotencyKey,
      input.requestFingerprint, PROPOSED_UPGRADE_PRORATION_POLICY.version, quote.catalogVersion, quote.sourcePeriodStart,
      quote.sourcePeriodEnd, quote.quoteInstant, quote.expiresAt, quote.eligibleSourcePaidMinor,
      calculation.unusedSourceMinor, calculation.destinationRemainderMinor, calculation.proposedDifferenceMinor,
      calculation.proposedPayableMinor, JSON.stringify({ syntheticFixtureId: quote.syntheticFixtureId, policy: calculation.policy }),
      actor.organizationId, quote.sourcePlanPriceId, quote.destinationPeriodPriceMinor,
      quote.planChangeRequestId ?? null,
    ]);
    if (result.rowCount !== 1 || !result.rows[0]) {
      const replay = await this.pool.query<{ id: string; status: string; requestFingerprint: string }>(
        `SELECT id, status, "requestFingerprint" FROM billing_upgrade_quotes WHERE "organizationId" = $1 AND "idempotencyKey" = $2`,
        [actor.organizationId, quote.quoteIdempotencyKey],
      );
      if (replay.rowCount === 1 && replay.rows[0]?.status === "DEMONSTRATION" && replay.rows[0].requestFingerprint === input.requestFingerprint) {
        await appendAudit(this.pool, {
          id: randomUUID(), organizationId: actor.organizationId, quoteId: replay.rows[0].id,
          eventType: "DEMONSTRATION_QUOTE_CREATED", actorUserId: actor.userId,
          idempotencyKey: `upgrade-quote-created:${actor.organizationId}:${quote.quoteIdempotencyKey}`,
          details: { syntheticFixtureId: quote.syntheticFixtureId, requestFingerprint: input.requestFingerprint },
        });
        return { id: replay.rows[0].id, status: "DEMONSTRATION" as const, authoritative: false as const, chargeable: false as const };
      }
      if (replay.rowCount === 1) throw new Error("UPGRADE_QUOTE_IDEMPOTENCY_CONFLICT");
      throw new Error("TENANT_SCOPED_DEMONSTRATION_QUOTE_NOT_CREATED");
    }
    await appendAudit(this.pool, {
      id: randomUUID(), organizationId: actor.organizationId, quoteId: result.rows[0].id,
      eventType: "DEMONSTRATION_QUOTE_CREATED", actorUserId: actor.userId,
      idempotencyKey: `upgrade-quote-created:${actor.organizationId}:${quote.quoteIdempotencyKey}`,
      details: { syntheticFixtureId: quote.syntheticFixtureId, requestFingerprint: input.requestFingerprint },
    });
    return { id: result.rows[0].id, status: "DEMONSTRATION" as const, authoritative: false as const, chargeable: false as const };
  }

  async insertVerifiedAttribution(input: Parameters<UpgradeQuoteLedgerRepository["insertVerifiedAttribution"]>[0]): Promise<void> {
    const evidence = input.evidence;
    const result = await this.pool.query(`
      INSERT INTO billing_upgrade_source_attributions (
        id, "organizationId", "quoteId", "paymentTransactionId", "eligibleAmountMinor", currency,
        "capturedAt", "evidenceSource", "evidenceSnapshot"
      )
      SELECT $1, q."organizationId", q.id, p.id, $5, $6, $7, $8, $9::jsonb
      FROM billing_upgrade_quotes q
      JOIN payment_transactions p ON p.id = $4 AND p."organizationId" = q."organizationId"
        AND p."subscriptionId" = q."subscriptionId" AND p.status = 'SUCCEEDED' AND p."razorpayPaymentId" IS NOT NULL
      WHERE q.id = $3 AND q."organizationId" = $2 AND q.status = 'DEMONSTRATION'
        AND q.authoritative = FALSE AND q.chargeable = FALSE AND p.currency = $6
        AND p."amountMinor" >= $5
      ON CONFLICT ("quoteId", "paymentTransactionId") DO NOTHING`, [
      input.id, input.actor.organizationId, input.quoteId, evidence.paymentTransactionId,
      evidence.eligibleAmountMinor, evidence.currency, evidence.capturedAt, evidence.evidenceSource,
      JSON.stringify(evidence.evidenceSnapshot),
    ]);
    if (result.rowCount !== 1) {
      const prior = await this.pool.query<{ id: string; eligibleAmountMinor: number; currency: string; capturedAt: Date; evidenceSource: string }>(`
        SELECT id, "eligibleAmountMinor", currency, "capturedAt", "evidenceSource"
        FROM billing_upgrade_source_attributions WHERE "organizationId" = $1 AND "quoteId" = $2 AND "paymentTransactionId" = $3`,
      [input.actor.organizationId, input.quoteId, evidence.paymentTransactionId]);
      if (prior.rowCount !== 1 || prior.rows[0]!.eligibleAmountMinor !== evidence.eligibleAmountMinor ||
          prior.rows[0]!.currency !== evidence.currency || prior.rows[0]!.capturedAt.getTime() !== evidence.capturedAt.getTime() ||
          prior.rows[0]!.evidenceSource !== evidence.evidenceSource) throw new Error("TENANT_SCOPED_SOURCE_PAYMENT_ATTRIBUTION_REJECTED");
    }
    await appendAudit(this.pool, {
      id: randomUUID(), organizationId: input.actor.organizationId, quoteId: input.quoteId,
      eventType: "VERIFIED_SOURCE_PAYMENT_ATTRIBUTED", actorUserId: input.actor.userId,
      idempotencyKey: `upgrade-attribution:${input.actor.organizationId}:${evidence.paymentTransactionId}`,
      details: { paymentTransactionId: evidence.paymentTransactionId, eligibleAmountMinor: evidence.eligibleAmountMinor, currency: evidence.currency, evidenceSource: evidence.evidenceSource },
    });
  }

  async reserveCredit(input: Parameters<UpgradeQuoteLedgerRepository["reserveCredit"]>[0]) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
      const idempotent = await client.query<{ id: string; amountMinor: number; currency: string; status: "RESERVED" | "CONSUMED" | "RELEASED"; quoteId: string; sourceAttributionId: string }>(
        `SELECT id, "amountMinor", currency, status, "quoteId" AS "quoteId", "sourceAttributionId" AS "sourceAttributionId"
         FROM billing_upgrade_credit_reservations WHERE "organizationId" = $1 AND "idempotencyKey" = $2 FOR UPDATE`,
        [input.actor.organizationId, input.idempotencyKey],
      );
      if (idempotent.rowCount === 1) {
        const prior = idempotent.rows[0]!;
        if (prior.amountMinor !== input.amountMinor || prior.currency !== input.currency || prior.quoteId !== input.quoteId || prior.sourceAttributionId !== input.attributionId) {
          throw new Error("CREDIT_IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_INPUT");
        }
        await client.query("COMMIT");
        return { id: prior.id, status: prior.status };
      }
      const source = await client.query<{ eligibleAmountMinor: number; currency: string }>(`
        SELECT a."eligibleAmountMinor", a.currency
        FROM billing_upgrade_source_attributions a
        JOIN billing_upgrade_quotes q ON q.id = a."quoteId" AND q."organizationId" = a."organizationId"
        WHERE a.id = $1 AND a."organizationId" = $2 AND q.id = $3
          AND q.status = 'DEMONSTRATION' AND q.authoritative = FALSE AND q.chargeable = FALSE
        FOR UPDATE OF a, q`, [input.attributionId, input.actor.organizationId, input.quoteId]);
      if (source.rowCount !== 1 || source.rows[0]!.currency !== input.currency || input.amountMinor > source.rows[0]!.eligibleAmountMinor) {
        throw new Error("CREDIT_ATTRIBUTION_SCOPE_OR_AMOUNT_MISMATCH");
      }
      const result = await client.query<{ id: string; status: "RESERVED" }>(`
        INSERT INTO billing_upgrade_credit_reservations (
          id, "organizationId", "quoteId", "sourceAttributionId", "idempotencyKey", "amountMinor", currency, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'RESERVED') RETURNING id, status`, [
        input.id, input.actor.organizationId, input.quoteId, input.attributionId,
        input.idempotencyKey, input.amountMinor, input.currency,
      ]);
      await appendAudit(client, {
        id: randomUUID(), organizationId: input.actor.organizationId, quoteId: input.quoteId,
        eventType: "CREDIT_RESERVED", actorUserId: input.actor.userId,
        idempotencyKey: `upgrade-credit-reserved:${input.actor.organizationId}:${input.idempotencyKey}`,
        details: { reservationId: result.rows[0]!.id, attributionId: input.attributionId, amountMinor: input.amountMinor, currency: input.currency },
      });
      await client.query("COMMIT");
      return result.rows[0]!;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async transitionReservation(input: Parameters<UpgradeQuoteLedgerRepository["transitionReservation"]>[0]): Promise<boolean> {
    const timestampField = input.to === "CONSUMED" ? '"consumedAt"' : '"releasedAt"';
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(`
        UPDATE billing_upgrade_credit_reservations
        SET status = $3, ${timestampField} = $4
        WHERE id = $1 AND "organizationId" = $2 AND status = 'RESERVED'
          AND EXISTS (
            SELECT 1 FROM billing_upgrade_quotes q
            WHERE q.id = billing_upgrade_credit_reservations."quoteId"
              AND q."organizationId" = $2 AND q.authoritative = FALSE AND q.chargeable = FALSE
          )`, [input.reservationId, input.actor.organizationId, input.to, input.at]);
      if (result.rowCount === 1) {
        const quote = await client.query<{ quoteId: string }>(`SELECT "quoteId" FROM billing_upgrade_credit_reservations WHERE id = $1 AND "organizationId" = $2`, [input.reservationId, input.actor.organizationId]);
        await appendAudit(client, {
          id: randomUUID(), organizationId: input.actor.organizationId, quoteId: quote.rows[0]?.quoteId ?? null,
          eventType: `CREDIT_${input.to}`, actorUserId: input.actor.userId,
          idempotencyKey: `upgrade-credit-${input.to.toLowerCase()}:${input.reservationId}`,
          details: { reservationId: input.reservationId, transitionedAt: input.at.toISOString() },
        });
      }
      await client.query("COMMIT");
      return result.rowCount === 1;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}

/** A runtime evidence verifier is intentionally absent until approved policy exists. */
export const DENY_SOURCE_PAYMENT_EVIDENCE: SourcePaymentEvidenceVerifier = Object.freeze({
  async verify() { return null; },
});

async function appendAudit(pool: Pick<Pool | PoolClient, "query">, event: {
  id: string; organizationId: string; quoteId: string | null; eventType: string; actorUserId: string;
  idempotencyKey: string; details: Record<string, unknown>;
}): Promise<void> {
  await pool.query(`
    INSERT INTO billing_upgrade_audit_events (id, "organizationId", "quoteId", "eventType", "actorUserId", "idempotencyKey", details)
    VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
    ON CONFLICT ("idempotencyKey") DO NOTHING`, [
    event.id, event.organizationId, event.quoteId, event.eventType, event.actorUserId,
    event.idempotencyKey, JSON.stringify(event.details),
  ]);
}

export type UpgradeLedgerTransactionClient = PoolClient;
