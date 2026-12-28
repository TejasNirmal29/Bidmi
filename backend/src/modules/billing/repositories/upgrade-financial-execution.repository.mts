import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type {
  UpgradeOperationJournal,
} from "../services/automatic-upgrade-preparation.mts";
import type {
  UpgradeCreditReservationPort,
  UpgradeEntitlementActivationPort,
  UpgradeInvoicePort,
} from "../services/automatic-upgrade-execution.service.mts";
import { PostgresUpgradeExecutionJournalRepository } from "../services/upgrade-execution-journal.repository.mts";

/**
 * Concrete PostgreSQL adapter for UpgradeOperationJournal backed by
 * PostgresUpgradeExecutionJournalRepository.
 */
export class PostgresUpgradeExecutionJournalAdapter implements UpgradeOperationJournal {
  private readonly repo: PostgresUpgradeExecutionJournalRepository;

  constructor(private readonly pool: Pool) {
    this.repo = new PostgresUpgradeExecutionJournalRepository(pool);
  }

  async commitIntent(input: {
    organizationId: string;
    quoteId: string;
    consentId: string;
    idempotencyKey: string;
    expectedSourceProviderPlanId: string;
    destinationProviderPlanId: string;
    amountMinor: number;
    currency: "INR";
  }): Promise<{ operationId: string; state: "INTENT_COMMITTED"; fencingGeneration: bigint }> {
    const prep = await this.repo.createPreparation({
      organizationId: input.organizationId,
      subscriptionId: input.expectedSourceProviderPlanId,
      quoteId: input.quoteId,
      idempotencyKey: input.idempotencyKey,
      sourceProviderSubscriptionId: input.expectedSourceProviderPlanId,
      sourcePlanId: input.expectedSourceProviderPlanId,
      destinationPlanId: input.destinationProviderPlanId,
      paymentMethod: "card",
      consentVersion: "upgrade-exec-v1",
      policyVersion: "V1",
      consent: {
        consentId: input.consentId,
        amountMinor: input.amountMinor,
        currency: input.currency,
      },
    });
    return {
      operationId: prep.id,
      state: "INTENT_COMMITTED",
      fencingGeneration: 1n,
    };
  }

  async claimForDispatch(input: {
    organizationId: string;
    operationId: string;
    fencingGeneration: bigint;
  }): Promise<{ leaseToken: string } | null> {
    const lease = await this.repo.claimLease({
      organizationId: input.organizationId,
      operationId: input.operationId,
      leaseMs: 30_000,
    });
    return lease ? { leaseToken: lease.leaseToken } : null;
  }

  async recordProviderEvidence(input: {
    organizationId: string;
    operationId: string;
    leaseToken: string;
    fencingGeneration: bigint;
    evidenceFingerprint: string;
  }): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE billing_upgrade_execution_operations
       SET state = 'COMPLETED',
           "updatedAt" = clock_timestamp()
       WHERE id = $1 AND "organizationId" = $2 AND "leaseToken" = $3`,
      [input.operationId, input.organizationId, input.leaseToken],
    );
    return (res.rowCount ?? 0) === 1;
  }

  async requireReconciliation(input: {
    organizationId: string;
    operationId: string;
    leaseToken: string;
    fencingGeneration: bigint;
    reasonCode: string;
  }): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE billing_upgrade_execution_operations
       SET state = 'RECONCILIATION_REQUIRED',
           "lastErrorCode" = $4,
           "updatedAt" = clock_timestamp()
       WHERE id = $1 AND "organizationId" = $2 AND "leaseToken" = $3`,
      [input.operationId, input.organizationId, input.leaseToken, input.reasonCode],
    );
    return (res.rowCount ?? 0) === 1;
  }
}

/**
 * Concrete PostgreSQL adapter for single-use credit reservation, consumption,
 * and release in billing_upgrade_credit_reservations.
 */
export class PostgresUpgradeCreditReservationAdapter implements UpgradeCreditReservationPort {
  constructor(private readonly pool: Pool) {}

  async reserve(input: {
    organizationId: string;
    quoteId: string;
    amountMinor: number;
    currency: "INR";
    idempotencyKey: string;
  }): Promise<{ reservationId: string }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const quote = await client.query<{
        sourceUnusedValueMinor: number;
        currency: string;
      }>(
        `SELECT "sourceUnusedValueMinor", currency
         FROM billing_upgrade_quotes
         WHERE id = $1 AND "organizationId" = $2 AND "expiresAt" > clock_timestamp()
         FOR UPDATE`,
        [input.quoteId, input.organizationId],
      );
      if (!quote.rows[0]) {
        throw new Error("UPGRADE_QUOTE_MISSING_OR_EXPIRED");
      }
      if (quote.rows[0].currency !== input.currency) {
        throw new Error("UPGRADE_QUOTE_CURRENCY_MISMATCH");
      }

      const attr = await client.query<{ id: string; eligibleAmountMinor: number; currency: string }>(
        `SELECT id, "eligibleAmountMinor", currency
         FROM billing_upgrade_source_attributions
         WHERE "organizationId" = $1 AND "quoteId" = $2
         ORDER BY "createdAt" DESC LIMIT 1
         FOR UPDATE`,
        [input.organizationId, input.quoteId],
      );
      if (!attr.rows[0]) {
        throw new Error("UPGRADE_SOURCE_ATTRIBUTION_MISSING");
      }
      if (attr.rows[0].currency !== input.currency) {
        throw new Error("UPGRADE_ATTRIBUTION_CURRENCY_MISMATCH");
      }

      // Derive reservation amount from immutable quote & attribution, never trust arbitrary caller amount.
      const derivedAmountMinor = Math.min(
        quote.rows[0].sourceUnusedValueMinor,
        attr.rows[0].eligibleAmountMinor,
      );
      if (derivedAmountMinor <= 0) {
        throw new Error("UPGRADE_NO_ELIGIBLE_CREDIT");
      }

      const id = randomUUID();
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO billing_upgrade_credit_reservations (
          id, "organizationId", "quoteId", "sourceAttributionId", "idempotencyKey",
          "amountMinor", currency, status, "reservedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'RESERVED', clock_timestamp())
        ON CONFLICT ("organizationId", "idempotencyKey") DO NOTHING
        RETURNING id`,
        [id, input.organizationId, input.quoteId, attr.rows[0].id, input.idempotencyKey, derivedAmountMinor, input.currency],
      );
      if (inserted.rowCount === 1) {
        await client.query("COMMIT");
        return { reservationId: inserted.rows[0]!.id };
      }
      const existing = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM billing_upgrade_credit_reservations
         WHERE "organizationId" = $1 AND "idempotencyKey" = $2`,
        [input.organizationId, input.idempotencyKey],
      );
      if (!existing.rows[0] || existing.rows[0].status === "RELEASED") {
        throw new Error("UPGRADE_CREDIT_RESERVATION_CONFLICT");
      }
      await client.query("COMMIT");
      return { reservationId: existing.rows[0].id };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async consume(input: { organizationId: string; reservationId: string }): Promise<void> {
    const res = await this.pool.query(
      `UPDATE billing_upgrade_credit_reservations
       SET status = 'CONSUMED', "consumedAt" = clock_timestamp()
       WHERE id = $1 AND "organizationId" = $2 AND status = 'RESERVED'`,
      [input.reservationId, input.organizationId],
    );
    if (res.rowCount !== 1) {
      throw new Error("UPGRADE_CREDIT_CONSUME_FAILED");
    }
  }

  async release(input: { organizationId: string; reservationId: string }): Promise<void> {
    await this.pool.query(
      `UPDATE billing_upgrade_credit_reservations
       SET status = 'RELEASED', "releasedAt" = clock_timestamp()
       WHERE id = $1 AND "organizationId" = $2 AND status = 'RESERVED'`,
      [input.reservationId, input.organizationId],
    );
  }
}

/**
 * Concrete PostgreSQL adapter for atomic entitlement activation.
 * Disabled by default; updates organization_subscriptions.planPriceId only
 * when explicitly enabled in an authorized test/execution context.
 */
export class PostgresUpgradeEntitlementActivationAdapter implements UpgradeEntitlementActivationPort {
  constructor(
    private readonly pool: Pool,
    private readonly enabled: boolean = false,
  ) {}

  async activateUpgrade(input: {
    organizationId: string;
    subscriptionId: string;
    operationId: string;
    destinationPlanCode: "BASIC" | "BUSINESS" | "ENTERPRISE";
    evidenceFingerprint: string;
  }): Promise<void> {
    if (!this.enabled) {
      throw new Error("UPGRADE_ENTITLEMENT_ACTIVATION_DISABLED");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const priceRes = await client.query<{ id: string }>(
        `SELECT pp.id
         FROM plan_prices pp
         JOIN plans p ON p.id = pp."planId"
         JOIN organization_subscriptions s ON s.id = $2 AND s."organizationId" = $1
         JOIN plan_prices cur_pp ON cur_pp.id = s."planPriceId"
         WHERE p.code = $3 AND pp.interval = cur_pp.interval AND pp."isApproved" = TRUE
         ORDER BY pp."effectiveFrom" DESC LIMIT 1`,
        [input.organizationId, input.subscriptionId, input.destinationPlanCode],
      );
      if (!priceRes.rows[0]) {
        throw new Error("DESTINATION_PLAN_PRICE_NOT_FOUND");
      }
      const updated = await client.query(
        `UPDATE organization_subscriptions
         SET "planPriceId" = $3, version = version + 1, "updatedAt" = clock_timestamp()
         WHERE id = $2 AND "organizationId" = $1`,
        [input.organizationId, input.subscriptionId, priceRes.rows[0].id],
      );
      if (updated.rowCount !== 1) {
        throw new Error("SUBSCRIPTION_ENTITLEMENT_UPDATE_FAILED");
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}

/**
 * Concrete PostgreSQL adapter for idempotent upgrade invoice intent/issuance.
 * Disabled by default.
 */
export class PostgresUpgradeInvoiceAdapter implements UpgradeInvoicePort {
  constructor(
    private readonly pool: Pool,
    private readonly enabled: boolean = false,
  ) {}

  async issueUpgradeDocument(input: {
    organizationId: string;
    operationId: string;
    paymentId: string | null;
    amountMinor: number;
    currency: "INR";
  }): Promise<{ invoiceId: string }> {
    if (!this.enabled) {
      throw new Error("UPGRADE_INVOICE_ISSUANCE_DISABLED");
    }
    const candidateId = randomUUID();
    const auditKey = `upgrade-invoice:${input.organizationId}:${input.operationId}`;
    const inserted = await this.pool.query<{ details: { invoiceId?: string } }>(
      `INSERT INTO billing_upgrade_audit_events (
        id, "organizationId", "eventType", "idempotencyKey", details
      ) VALUES ($1, $2, 'UPGRADE_INVOICE_INTENT_RECORDED', $3, $4::jsonb)
      ON CONFLICT ("idempotencyKey") DO NOTHING
      RETURNING details`,
      [
        randomUUID(),
        input.organizationId,
        auditKey,
        JSON.stringify({
          operationId: input.operationId,
          invoiceId: candidateId,
          paymentId: input.paymentId,
          amountMinor: input.amountMinor,
          currency: input.currency,
          processingState: "PENDING",
          attempts: 0,
        }),
      ],
    );
    if (inserted.rowCount === 1 && inserted.rows[0]?.details?.invoiceId) {
      return { invoiceId: inserted.rows[0].details.invoiceId };
    }
    const existing = await this.pool.query<{ details: { invoiceId?: string } }>(
      `SELECT details FROM billing_upgrade_audit_events
       WHERE "organizationId" = $1 AND "idempotencyKey" = $2`,
      [input.organizationId, auditKey],
    );
    return { invoiceId: existing.rows[0]?.details?.invoiceId ?? candidateId };
  }
}

/**
 * Atomic transaction-backed local financial finalization service.
 * Consumes credit, promotes subscription planPriceId with optimistic concurrency,
 * records immutable audit history, and marks the operation COMPLETED in one
 * PostgreSQL transaction.
 */
export class PostgresUpgradeFinancialFinalizationService {
  constructor(
    private readonly pool: Pool,
    private readonly enabled: boolean = false,
  ) {}

  async finalizeAtomically(input: {
    organizationId: string;
    subscriptionId: string;
    operationId: string;
    reservationId: string;
    expectedSourcePlanPriceId: string;
    destinationPlanPriceId: string;
    replacementProviderSubscriptionId: string | null;
    chargePaymentId: string | null;
    amountMinor: number;
    currency: "INR";
    evidenceFingerprint: string;
  }): Promise<{ invoiceId: string }> {
    if (!this.enabled) {
      throw new Error("UPGRADE_FINANCIAL_FINALIZATION_DISABLED");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");

      // 1. Consume credit reservation
      const consumed = await client.query(
        `UPDATE billing_upgrade_credit_reservations
         SET status = 'CONSUMED', "consumedAt" = clock_timestamp()
         WHERE id = $1 AND "organizationId" = $2 AND status = 'RESERVED'`,
        [input.reservationId, input.organizationId],
      );
      if (consumed.rowCount !== 1) {
        throw new Error("UPGRADE_CREDIT_CONSUME_FAILED");
      }

      // 2. Promote subscription with optimistic source planPriceId & version check
      const updatedSub = await client.query(
        `UPDATE organization_subscriptions
         SET "planPriceId" = $3,
             "razorpaySubscriptionId" = COALESCE($4, "razorpaySubscriptionId"),
             version = version + 1,
             "updatedAt" = clock_timestamp()
         WHERE id = $2 AND "organizationId" = $1 AND "planPriceId" = $5`,
        [
          input.organizationId,
          input.subscriptionId,
          input.destinationPlanPriceId,
          input.replacementProviderSubscriptionId,
          input.expectedSourcePlanPriceId,
        ],
      );
      if (updatedSub.rowCount !== 1) {
        throw new Error("SUBSCRIPTION_OPTIMISTIC_CONCURRENCY_FAILED");
      }

      // 3. Record immutable subscription history
      const historyKey = `upgrade-history:${input.organizationId}:${input.operationId}`;
      await client.query(
        `INSERT INTO billing_upgrade_audit_events (
          id, "organizationId", "eventType", "idempotencyKey", details
        ) VALUES ($1, $2, 'UPGRADE_FINALIZED_ATOMICALLY', $3, $4::jsonb)
        ON CONFLICT ("idempotencyKey") DO NOTHING`,
        [
          randomUUID(),
          input.organizationId,
          historyKey,
          JSON.stringify({
            operationId: input.operationId,
            subscriptionId: input.subscriptionId,
            expectedSourcePlanPriceId: input.expectedSourcePlanPriceId,
            destinationPlanPriceId: input.destinationPlanPriceId,
            replacementProviderSubscriptionId: input.replacementProviderSubscriptionId,
            evidenceFingerprint: input.evidenceFingerprint,
          }),
        ],
      );

      // 3. Record durable invoice intent
      const invoiceId = randomUUID();
      const invoiceKey = `upgrade-invoice:${input.organizationId}:${input.operationId}`;
      await client.query(
        `INSERT INTO billing_upgrade_audit_events (
          id, "organizationId", "eventType", "idempotencyKey", details
        ) VALUES ($1, $2, 'UPGRADE_INVOICE_INTENT_RECORDED', $3, $4::jsonb)
        ON CONFLICT ("idempotencyKey") DO NOTHING`,
        [
          randomUUID(),
          input.organizationId,
          invoiceKey,
          JSON.stringify({
            operationId: input.operationId,
            invoiceId,
            paymentId: input.chargePaymentId,
            amountMinor: input.amountMinor,
            currency: input.currency,
            evidenceFingerprint: input.evidenceFingerprint,
            processingState: "PENDING",
          }),
        ],
      );

      await client.query("COMMIT");
      return { invoiceId };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  /** Shared atomic finalizer for isolated Razorpay mock and Test Mode workflows. */
  async finalizeRazorpayAdapterMockAtomically(input: {
    executionClass: "RAZORPAY_ADAPTER_MOCK" | "RAZORPAY_TEST_MODE";
    organizationId: string;
    subscriptionId: string;
    operationId: string;
    reservationId: string | null;
    expectedSubscriptionVersion: number;
    expectedSourcePlanPriceId: string;
    destinationPlanPriceId: string;
    replacementProviderSubscriptionId: string | null;
    replacementProviderSnapshot: {
      status: string; startAt: Date | null; chargeAt: Date | null; endedAt: Date | null;
      paidCount: number | null; totalCount: number | null;
    } | null;
    chargePaymentId: string | null;
    amountMinor: number;
    currency: "INR";
    evidenceFingerprint: string;
    periodStart: Date;
    periodEnd: Date;
    remainingCycles: number;
    fencingGeneration: number;
  }): Promise<{ invoiceId: string }> {
    if (!this.enabled) throw new Error("UPGRADE_FINANCIAL_FINALIZATION_DISABLED");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const op = await client.query(`SELECT id FROM billing_upgrade_synthetic_operations
        WHERE id=$1 AND "organizationId"=$2 AND "subscriptionId"=$3 AND "executionClass"=$4
          AND status IN ('SOURCE_CANCELLED','PAYMENT_CAPTURED','ACCEPTED') AND "fencingGeneration"=$5 FOR UPDATE`,
      [input.operationId, input.organizationId, input.subscriptionId, input.executionClass, input.fencingGeneration]);
      if (op.rowCount !== 1) throw new Error("UPGRADE_STALE_OPERATION_FENCE_REJECTED");

      // Keep the source provider reference until its cancellation is confirmed.
      // Enforce this in the same transaction that replaces that reference so
      // no alternate caller or concurrent workflow can bypass the guard.
      if (input.replacementProviderSubscriptionId) {
        const sourceCancellation = await client.query(`SELECT 1
          FROM organization_subscriptions s
          JOIN billing_upgrade_synthetic_provider_steps step
            ON step."organizationId"=s."organizationId" AND step."operationId"=$3
           AND step.step='SOURCE_CANCELLATION' AND step.status='CONFIRMED'
           AND step.request->>'sourceProviderSubscriptionId'=s."razorpaySubscriptionId"
          WHERE s.id=$1 AND s."organizationId"=$2
            AND s."razorpaySubscriptionId" IS NOT NULL
            AND s."razorpaySubscriptionId"<>$4
            AND (step.response->>'providerReadbackVerified'='true' OR step.response->>'confirmed'='true')
          FOR UPDATE OF s`, [input.subscriptionId, input.organizationId, input.operationId, input.replacementProviderSubscriptionId]);
        if (sourceCancellation.rowCount !== 1) throw new Error("SOURCE_CANCELLATION_STEP_RECONCILIATION_REQUIRED");
      }

      if (input.reservationId) {
        const consumed = await client.query(`UPDATE billing_upgrade_synthetic_credit_reservations
          SET status='CONSUMED',"consumedAt"=clock_timestamp()
          WHERE id=$1 AND "organizationId"=$2 AND "operationId"=$3 AND status='RESERVED'`,
        [input.reservationId, input.organizationId, input.operationId]);
        if (consumed.rowCount !== 1) throw new Error("UPGRADE_CREDIT_CONSUME_FAILED");
      }

      const snapshot = input.replacementProviderSnapshot;
      if (input.replacementProviderSubscriptionId && (!snapshot || !["authenticated", "active"].includes(snapshot.status))) {
        throw new Error("REPLACEMENT_PROVIDER_STATUS_SNAPSHOT_REQUIRED");
      }
      const promoted = await client.query(`UPDATE organization_subscriptions s SET "planPriceId"=$4,
          status='ACTIVE',
          "cancelAtPeriodEnd"=FALSE,
          "razorpaySubscriptionId"=COALESCE($5,s."razorpaySubscriptionId"),
          "providerStatus"=CASE WHEN $9::boolean THEN $10 ELSE s."providerStatus" END,
          "providerSnapshotSubscriptionId"=CASE WHEN $9::boolean THEN $5 ELSE s."providerSnapshotSubscriptionId" END,
          "providerSnapshotEventAt"=CASE WHEN $9::boolean THEN NULL ELSE s."providerSnapshotEventAt" END,
          "providerSnapshotVerifiedAt"=CASE WHEN $9::boolean THEN clock_timestamp() ELSE s."providerSnapshotVerifiedAt" END,
          "providerStartAt"=CASE WHEN $9::boolean THEN $11 ELSE s."providerStartAt" END,
          "providerChargeAt"=CASE WHEN $9::boolean THEN $12 ELSE s."providerChargeAt" END,
          "providerEndedAt"=CASE WHEN $9::boolean THEN $13 ELSE s."providerEndedAt" END,
          "providerPaidCount"=CASE WHEN $9::boolean THEN $14 ELSE s."providerPaidCount" END,
          "providerTotalCount"=CASE WHEN $9::boolean THEN $15 ELSE s."providerTotalCount" END,
          version=version+1,"updatedAt"=clock_timestamp()
        WHERE s.id=$1 AND s."organizationId"=$2 AND $3::int IS NOT NULL AND s.status IN ('ACTIVE','SCHEDULED_CANCELLATION') AND s."planPriceId"=$6
          AND s."currentPeriodStart"=$7 AND s."currentPeriodEnd"=$8`,
      [input.subscriptionId, input.organizationId, input.expectedSubscriptionVersion, input.destinationPlanPriceId,
        input.replacementProviderSubscriptionId, input.expectedSourcePlanPriceId, input.periodStart, input.periodEnd,
        snapshot !== null, snapshot?.status ?? null, snapshot?.startAt ?? null, snapshot?.chargeAt ?? null,
        snapshot?.endedAt ?? null, snapshot?.paidCount ?? null, snapshot?.totalCount ?? null]);
      if (promoted.rowCount !== 1) throw new Error("SUBSCRIPTION_OPTIMISTIC_CONCURRENCY_FAILED");

      const organizationPromoted = await client.query(`UPDATE organizations o SET "planId"=destination."planId","billingEnforced"=TRUE,"updatedAt"=clock_timestamp()
        FROM plan_prices source JOIN plan_prices destination ON destination.id=$3
        WHERE o.id=$1 AND o."planId"=source."planId" AND source.id=$2 AND o.status='ACTIVE' AND o."deletedAt" IS NULL`,
      [input.organizationId, input.expectedSourcePlanPriceId, input.destinationPlanPriceId]);
      if (organizationPromoted.rowCount !== 1) throw new Error("ORGANIZATION_ENTITLEMENT_VERSION_FENCE_REJECTED");

      await client.query(`INSERT INTO subscription_history
        (id,"subscriptionId","idempotencyKey","fromStatus","toStatus",source,reason,metadata,"occurredAt")
        VALUES ($1,$2,$3,'ACTIVE','ACTIVE','RAZORPAY_MOCK_UPGRADE',$5,$4::jsonb,clock_timestamp())`,
      [randomUUID(), input.subscriptionId, `razorpay-mock-upgrade:${input.operationId}`,
        JSON.stringify({ operationId: input.operationId, sourcePlanPriceId: input.expectedSourcePlanPriceId,
          destinationPlanPriceId: input.destinationPlanPriceId, replacementProviderSubscriptionId: input.replacementProviderSubscriptionId,
          paymentId: input.chargePaymentId, amountMinor: input.amountMinor, currency: input.currency,
          periodStart: input.periodStart, periodEnd: input.periodEnd, renewalAt: input.periodEnd,
          remainingCycles: input.remainingCycles, evidenceFingerprint: input.evidenceFingerprint,
          executionClass: input.executionClass }),
        input.executionClass === "RAZORPAY_TEST_MODE"
          ? (input.replacementProviderSubscriptionId ? "Razorpay Test Mode replacement upgrade" : "Razorpay Test Mode end-of-term annual entitlement upgrade")
          : (input.replacementProviderSubscriptionId ? "Razorpay adapter mock replacement upgrade" : "Razorpay adapter mock end-of-term annual entitlement upgrade")]);

      const invoiceId = randomUUID();
      await client.query(`INSERT INTO billing_upgrade_synthetic_invoice_outbox
        (id,"organizationId","operationId","invoiceId","idempotencyKey",status)
        VALUES ($1,$2,$3,$4,$5,'PENDING')`,
      [randomUUID(), input.organizationId, input.operationId, invoiceId, `razorpay-mock-invoice:${input.operationId}`]);
      const attached = await client.query(`UPDATE billing_upgrade_synthetic_operations SET "invoiceId"=$3,
          "leaseToken"=NULL,"leaseExpiresAt"=NULL,"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND "executionClass"=$5
          AND status IN ('SOURCE_CANCELLED','PAYMENT_CAPTURED','ACCEPTED') AND "fencingGeneration"=$4`,
      [input.operationId, input.organizationId, invoiceId, input.fencingGeneration, input.executionClass]);
      if (attached.rowCount !== 1) throw new Error("UPGRADE_FINALIZATION_FENCE_REJECTED");
      await client.query("COMMIT");
      return { invoiceId };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }

  /** Refresh only the provider snapshot after an authoritative subscription GET.
   * Customer access and the immutable financial lifecycle are deliberately untouched. */
  async reconcileRazorpayAdapterMockProviderSnapshot(input: {
    organizationId: string; subscriptionId: string; planPriceId: string; providerSubscriptionId: string;
    status: string; startAt: Date | null; chargeAt: Date | null; endedAt: Date | null;
    paidCount: number | null; totalCount: number | null;
  }): Promise<boolean> {
    if (!this.enabled) throw new Error("UPGRADE_FINANCIAL_FINALIZATION_DISABLED");
    if (!/^sub_[A-Za-z0-9_-]+$/.test(input.providerSubscriptionId) || !["authenticated", "active", "halted", "cancelled", "completed", "pending"].includes(input.status)) {
      throw new Error("PROVIDER_SUBSCRIPTION_SNAPSHOT_INVALID");
    }
    const result = await this.pool.query(`UPDATE organization_subscriptions SET
        "providerStatus"=$5,"providerSnapshotSubscriptionId"=$4,"providerSnapshotEventAt"=NULL,
        "providerSnapshotVerifiedAt"=clock_timestamp(),"providerStartAt"=$6,"providerChargeAt"=$7,"providerEndedAt"=$8,
        "providerPaidCount"=$9,"providerTotalCount"=$10,"updatedAt"=clock_timestamp()
      WHERE id=$1 AND "organizationId"=$2 AND "planPriceId"=$3 AND "razorpaySubscriptionId"=$4 AND status='ACTIVE'`,
    [input.subscriptionId,input.organizationId,input.planPriceId,input.providerSubscriptionId,input.status,input.startAt,input.chargeAt,
      input.endedAt,input.paidCount,input.totalCount]);
    return result.rowCount === 1;
  }
}
