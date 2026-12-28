import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { PostgresUpgradeFinancialFinalizationService } from "../repositories/upgrade-financial-execution.repository.mts";
import { SyntheticUpgradeError, SyntheticUpgradeVerticalSliceService, type SyntheticUpgradeActor } from "./synthetic-upgrade-vertical-slice.service.mts";
import { RazorpayReplacementUpgradeError, type RazorpayReplacementUpgradeProvider } from "../providers/razorpay/razorpay-replacement-upgrade-provider.mts";
import { verifyCheckoutSignature, verifyOrderSignature, verifyWebhookSignature } from "../providers/razorpay/signatures.mts";
import { persistImmutableBillingPaymentContext } from "../repositories/billing-payment-context.repository.mts";

import type { CoreCheckoutExternalTestGuard } from "./core-checkout.service.mts";
import type { UpgradeExecutionClass } from "./synthetic-upgrade-vertical-slice.service.mts";

const mockExecutionClass = "RAZORPAY_ADAPTER_MOCK" as const;
type RazorpayExecutionClass = Exclude<UpgradeExecutionClass, "SYNTHETIC_ONLY">;

type UpgradeOperation = {
  id: string; organizationId: string; quoteId: string; subscriptionId: string; actorUserId: string;
  status: string; idempotencyKey: string; replacementSubscriptionId: string | null; orderId: string | null;
  paymentId: string | null; reservationId: string | null; invoiceId: string | null; fencingGeneration: string; lastErrorCode?: string | null;
};

/**
 * Provider-specific workflow over the shared durable quote, consent, credit,
 * operation, history and non-legal invoice ledger. executionClass is selected
 * by the composition root so loopback adapter tests cannot be confused with
 * actual bounded Razorpay Test Mode operations.
 */
export class RazorpayAdapterMockUpgradeService {
  private readonly quotes: SyntheticUpgradeVerticalSliceService;
  private readonly finalizer: PostgresUpgradeFinancialFinalizationService;

  constructor(
    private readonly pool: Pool,
    private readonly provider: RazorpayReplacementUpgradeProvider,
    private readonly enabled: boolean,
    private readonly externalTestGuard?: CoreCheckoutExternalTestGuard,
    private readonly executionClass: RazorpayExecutionClass = mockExecutionClass,
  ) {
    this.quotes = new SyntheticUpgradeVerticalSliceService(pool, enabled, executionClass);
    this.finalizer = new PostgresUpgradeFinancialFinalizationService(pool, enabled);
  }

  async createQuote(actor: SyntheticUpgradeActor, input: { destinationPlanCode: string; destinationInterval?: "MONTH" | "YEAR"; idempotencyKey: string }) {
    this.requireEnabled();
    return this.quotes.createQuote(actor, { ...input, executionClass: this.executionClass });
  }

  async consent(actor: SyntheticUpgradeActor, input: { quoteId: string; quoteFingerprint: string; idempotencyKey: string }) {
    this.requireEnabled();
    const consentVersion = this.executionClass === "RAZORPAY_TEST_MODE" ? "razorpay-test-mode-consent-v1" : "razorpay-adapter-mock-consent-v1";
    return this.quotes.consent(actor, { ...input, consentVersion, idempotencyKey: input.idempotencyKey });
  }

  async begin(actor: SyntheticUpgradeActor, input: { quoteId: string; quoteFingerprint: string; idempotencyKey: string }) {
    this.requireEnabled();
    await this.quotes.assertDisposableDatabase();
    if (!input.idempotencyKey?.trim()) throw new SyntheticUpgradeError(400, "IDEMPOTENCY_KEY_REQUIRED");
    const consentVersion = this.executionClass === "RAZORPAY_TEST_MODE" ? "razorpay-test-mode-consent-v1" : "razorpay-adapter-mock-consent-v1";
    const client = await this.pool.connect();
    let op!: UpgradeOperation;
    let request!: { sourceProviderSubscriptionId: string; destinationPlanId: string; destinationAmountMinor: number; upfrontAmountMinor: number; totalCount: number; periodEnd: Date; collectionStrategy: string };
    try {
      await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
      const prior = await client.query<UpgradeOperation>(`SELECT o.id,o."organizationId",o."quoteId",o."subscriptionId",o."actorUserId",o.status,
        o."idempotencyKey",o."replacementSubscriptionId",o."orderId",o."paymentId",o."reservationId",o."invoiceId",o."fencingGeneration"::text
        FROM billing_upgrade_synthetic_operations o WHERE o."organizationId"=$1 AND o."quoteId"=$2 FOR UPDATE`, [actor.organizationId, input.quoteId]);
      if (prior.rowCount) {
        op = prior.rows[0]!;
        if (op.actorUserId !== actor.userId || op.idempotencyKey !== input.idempotencyKey) throw new SyntheticUpgradeError(409, "UPGRADE_OPERATION_REPLAY_CONFLICT");
        await client.query("COMMIT");
        return this.operationView(actor, op.id);
      }
      const source = await client.query<any>(`SELECT q.id AS "quoteId",q."quoteFingerprint",q."subscriptionId",q."sourcePlanPriceId",q."destinationPlanPriceId",
          q."sourcePaymentTransactionId",q."sourcePaymentProviderId",q."sourceCreditMinor",q."destinationRemainderMinor",q."payableMinor",
          q.currency,q."periodStart",q."periodEnd",q."remainingCycles",q.snapshot,q."expiresAt",s.version AS "subscriptionVersion",
          s."razorpaySubscriptionId" AS "sourceProviderSubscriptionId",dp."razorpayPlanId" AS "destinationPlanId",dp."amountMinor" AS "destinationAmountMinor",s.status AS "subscriptionStatus",
          s."planPriceId" AS "currentPlanPriceId",s."currentPeriodStart",s."currentPeriodEnd"
        FROM billing_upgrade_synthetic_quotes q
        JOIN organization_subscriptions s ON s.id=q."subscriptionId" AND s."organizationId"=q."organizationId"
        JOIN plan_prices dp ON dp.id=q."destinationPlanPriceId"
        JOIN payment_transactions pt ON pt.id=q."sourcePaymentTransactionId" AND pt."organizationId"=q."organizationId"
          AND pt."subscriptionId"=s.id AND pt."razorpayPaymentId"=q."sourcePaymentProviderId" AND pt.status='SUCCEEDED'
          AND (pt."amountMinor"=q."sourcePaidMinor" OR EXISTS (
            SELECT 1 FROM billing_upgrade_synthetic_operations op
            JOIN billing_upgrade_synthetic_quotes uq ON uq.id=op."quoteId" AND uq."organizationId"=op."organizationId"
            WHERE op."organizationId"=q."organizationId" AND op."subscriptionId"=s.id
              AND op."paymentId"=pt."razorpayPaymentId" AND op.status IN ('SOURCE_CANCELLED','COMPLETED')
              AND uq."destinationPlanPriceId"=q."sourcePlanPriceId"
          )) AND pt.currency=q.currency
          AND COALESCE(pt."providerCapturedAt",pt."providerCreatedAt",pt."createdAt",s."currentPeriodStart")=q."sourceCapturedAt"
          AND pt."providerPayload"->>'status'='captured'
          AND (NULLIF(pt."providerPayload"->>'subscription_id','') IS NULL OR pt."providerPayload"->>'subscription_id'=s."razorpaySubscriptionId")
          AND COALESCE(NULLIF(pt."providerPayload"->>'amount_refunded','')::bigint,0)=0
          AND COALESCE(pt."providerPayload"->>'refund_status','none') IN ('none','')
          AND COALESCE(pt."providerPayload"->>'dispute_status','none') IN ('none','')
        JOIN billing_upgrade_synthetic_consents c ON c."organizationId"=q."organizationId" AND c."quoteId"=q.id
          AND c."actorUserId"=$3 AND c."quoteFingerprint"=q."quoteFingerprint" AND c."consentVersion"=$5
          AND c."consentSnapshot"->>'executionClass'=$6
        WHERE q.id=$1 AND q."organizationId"=$2 AND q."quoteFingerprint"=$4 AND q."executionClass"=$6
          AND q."expiresAt">clock_timestamp() AND s.status IN ('ACTIVE','SCHEDULED_CANCELLATION') AND s."planPriceId"=q."sourcePlanPriceId"
          AND s.version=(q.snapshot->>'sourceSubscriptionVersion')::integer
          AND s."currentPeriodStart"=q."periodStart" AND s."currentPeriodEnd"=q."periodEnd"
          AND dp."isApproved"=TRUE AND dp."razorpayPlanId" IS NOT NULL
        FOR UPDATE OF q,s,pt`, [input.quoteId, actor.organizationId, actor.userId, input.quoteFingerprint, consentVersion, this.executionClass]);
      const q = source.rows[0];
      if (!q) throw new SyntheticUpgradeError(409, "QUOTE_CONSENT_EXPIRED_EVIDENCE_STALE_OR_SUBSCRIPTION_CHANGED");
      if (!q.sourceProviderSubscriptionId || !q.destinationPlanId || !Number.isSafeInteger(q.payableMinor) || q.payableMinor < 0) throw new SyntheticUpgradeError(409, "QUOTE_PROVIDER_MAPPING_INVALID");
      const creditMinor = Math.min(q.sourceCreditMinor, q.destinationRemainderMinor);
      const reservationId = creditMinor > 0 ? randomUUID() : null;
      const operationId = randomUUID();
      const generation = 1;
      op = { id: operationId, organizationId: actor.organizationId, quoteId: q.quoteId, subscriptionId: q.subscriptionId,
        actorUserId: actor.userId, status: "ACCEPTED", idempotencyKey: input.idempotencyKey, replacementSubscriptionId: null,
        orderId: null, paymentId: null, reservationId, invoiceId: null, fencingGeneration: String(generation) };
      await client.query(`INSERT INTO billing_upgrade_synthetic_operations
        (id,"organizationId","quoteId","subscriptionId","actorUserId",status,"executionClass","idempotencyKey","expectedSubscriptionVersion",
         "reservationId","fencingGeneration")
        VALUES ($1,$2,$3,$4,$5,'ACCEPTED',$6,$7,$8,$9,$10)`,
      [operationId, actor.organizationId, q.quoteId, q.subscriptionId, actor.userId, this.executionClass, input.idempotencyKey, q.subscriptionVersion, reservationId, generation]);
      if (creditMinor > 0) {
        await client.query(`INSERT INTO billing_upgrade_synthetic_credit_reservations
        (id,"organizationId","quoteId","operationId","sourcePaymentTransactionId","amountMinor",currency,status)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'RESERVED')`,
        [reservationId, actor.organizationId, q.quoteId, operationId, q.sourcePaymentTransactionId, creditMinor, q.currency]);
      }
      if (Number(q.remainingCycles) > 0) {
        await this.insertStep(client, actor.organizationId, operationId, "REPLACEMENT_CREATE", `${operationId}:replacement-create`, "INTENT",
          { sourceProviderSubscriptionId: q.sourceProviderSubscriptionId, destinationPlanId: q.destinationPlanId, startAt: q.periodEnd, totalCount: q.remainingCycles });
      }
      await client.query("COMMIT");
      request = { sourceProviderSubscriptionId: q.sourceProviderSubscriptionId, destinationPlanId: q.destinationPlanId,
        destinationAmountMinor: Number(q.destinationAmountMinor ?? 0),
        upfrontAmountMinor: Number(q.payableMinor ?? 0),
        totalCount: q.remainingCycles, periodEnd: q.periodEnd, collectionStrategy: q.snapshot?.collectionStrategy ?? "" };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      const code = (error as { code?: string })?.code;
      if (code === "40001" || code === "23505") throw new SyntheticUpgradeError(409, "UPGRADE_ALREADY_IN_PROGRESS_OR_CREDIT_RESERVED");
      throw error;
    } finally { client.release(); }

    if (Number(request.totalCount) === 0) {
      // Guard: only the persisted END_OF_TERM strategy may legitimately have no replacement subscription.
      // A monthly operation (AFTER_MANDATE) with a null replacementSubscriptionId due to a bug or race
      // must never bypass mandatory mandate authorization; reject it here before any provider call.
      if (request.collectionStrategy !== "ONE_RAZORPAY_DIFFERENTIAL_ORDER_END_OF_TERM") {
        throw new SyntheticUpgradeError(409, "MONTHLY_OPERATION_MISSING_REPLACEMENT_SUBSCRIPTION");
      }
      const loadedQuote = await this.loadQuote(actor.organizationId, op.quoteId);
      if (Number(loadedQuote.payableMinor) === 0) {
        await this.finalize(actor, op.id, loadedQuote.quoteFingerprint);
        return this.operationView(actor, op.id);
      }
      return this.createDifferentialOrder(actor, op, loadedQuote);
    }

    // Subscription POST is non-idempotent at the provider. The durable intent
    // above is the only dispatch authorization; an ambiguous result is never retried.
    if (this.externalTestGuard) {
      try {
        await this.externalTestGuard.reserveSourceSubscription({
          organizationId: actor.organizationId,
          razorpayPlanId: request.destinationPlanId,
          amountMinor: request.destinationAmountMinor,
          idempotencyKey: `upgrade-replacement:${op.id}`,
        });
      } catch {
        // The durable step already exists, but a rejected exposure reservation
        // guarantees that no provider POST was dispatched.
        await this.markStepAndOperation(op.id, actor.organizationId, "REPLACEMENT_CREATE",
          "SUBSCRIPTION_NOT_DISPATCHED_EXPOSURE_GUARD", false);
        return this.operationView(actor, op.id);
      }
    }
    try {
      const created = await this.provider.createReplacementSubscription({ operationId: op.id, idempotencyKey: input.idempotencyKey,
        organizationId: actor.organizationId, sourceProviderSubscriptionId: request.sourceProviderSubscriptionId,
        destinationPlanId: request.destinationPlanId, totalCount: request.totalCount,
        upfrontAmountMinor: request.collectionStrategy === "ONE_RAZORPAY_SUBSCRIPTION_CHECKOUT_WITH_UPFRONT_DIFFERENTIAL"
          ? request.upfrontAmountMinor : 0,
        expectedSourcePeriodEnd: request.periodEnd });
      await this.pool.query(`UPDATE billing_upgrade_synthetic_provider_steps SET status='CONFIRMED',response=$3::jsonb,"confirmedAt"=clock_timestamp()
        WHERE "operationId"=$1 AND "organizationId"=$2 AND step='REPLACEMENT_CREATE' AND status='INTENT'`,
      [op.id, actor.organizationId, JSON.stringify({ outcome: "CONFIRMED_SUCCESS", replacementSubscriptionId: created.replacementSubscriptionId, checkoutUrl: created.shortUrl })]);
      await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='REPLACEMENT_CREATED',"replacementSubscriptionId"=$3,"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND "executionClass"=$4 AND status='ACCEPTED' AND "fencingGeneration"=1`,
      [op.id, actor.organizationId, created.replacementSubscriptionId, this.executionClass]);
    } catch (error) {
      const typed = error instanceof RazorpayReplacementUpgradeError ? error : null;
      await this.markStepAndOperation(op.id, actor.organizationId, "REPLACEMENT_CREATE", typed?.code ?? "SUBSCRIPTION_CREATE_AMBIGUOUS",
        typed?.ambiguous ?? true, "RECONCILIATION_REQUIRED", false, typed?.outcome ?? "AMBIGUOUS_OUTCOME");
      return this.operationView(actor, op.id);
    }
    return this.operationView(actor, op.id);
  }

  async abandonUnauthorisedCheckout(actor: SyntheticUpgradeActor, operationId: string) {
    this.requireEnabled();
    await this.quotes.assertDisposableDatabase();
    const op = await this.loadOperation(actor, operationId);
    if (op.status === "FAILED" && op.lastErrorCode === "CHECKOUT_DISMISSED") return this.operationView(actor, op.id);
    if (!op.replacementSubscriptionId || !["REPLACEMENT_CREATED", "AWAITING_AUTHORIZATION"].includes(op.status) || op.orderId || op.paymentId) {
      throw new SyntheticUpgradeError(409, "UPGRADE_CHECKOUT_CANNOT_BE_ABANDONED_IN_ITS_CURRENT_STATE");
    }
    const authorization = await this.pool.query(`SELECT 1 FROM billing_upgrade_synthetic_provider_steps
      WHERE "operationId"=$1 AND "organizationId"=$2 AND step='MANDATE_AUTHORIZATION' AND status='CONFIRMED' LIMIT 1`, [op.id, actor.organizationId]);
    if (authorization.rowCount) throw new SyntheticUpgradeError(409, "UPGRADE_CHECKOUT_WAS_ALREADY_AUTHORIZED; CHECK_BILLING_STATUS");
    const quote = await this.loadQuote(actor.organizationId, op.quoteId);
    const paidAmountProtectionMinor = Number(quote.payableMinor) > 0
      ? Number(quote.payableMinor)
      : Number(quote.destinationPriceMinor);
    if (this.externalTestGuard?.reserveCancellationAttempt) {
      try {
        await this.externalTestGuard.reserveCancellationAttempt({ organizationId: actor.organizationId, idempotencyKey: `${op.id}:abandon-replacement` });
      } catch {
        throw new SyntheticUpgradeError(409, "TEST_MODE_CANCELLATION_GUARD_BLOCKED; CHECK_BILLING_STATUS");
      }
    }

    await this.pool.query(`INSERT INTO billing_upgrade_synthetic_provider_steps
      (id,"organizationId","operationId",step,"idempotencyKey",status,request)
      VALUES ($1,$2,$3,'REPLACEMENT_CANCELLATION',$4,'INTENT',$5::jsonb)
      ON CONFLICT ("operationId",step) DO NOTHING`,
    [randomUUID(), actor.organizationId, op.id, `${op.id}:abandon-replacement`, JSON.stringify({ replacementSubscriptionId: op.replacementSubscriptionId })]);

    let canceled: { cancelled: boolean; status: string };
    try {
      canceled = await this.provider.cancelUnauthorisedReplacement({ replacementSubscriptionId: op.replacementSubscriptionId, paidAmountProtectionMinor });
    } catch (error) {
      const code = error instanceof RazorpayReplacementUpgradeError ? error.code : "REPLACEMENT_CANCELLATION_AMBIGUOUS";
      await this.markStepAndOperation(op.id, actor.organizationId, "REPLACEMENT_CANCELLATION", code, true, "RECONCILIATION_REQUIRED");
      throw new SyntheticUpgradeError(503, "RAZORPAY_CHECKOUT_CANCELLATION_UNCONFIRMED; REFRESH_BILLING_BEFORE_RETRY");
    }
    if (!canceled.cancelled) {
      await this.pool.query(`UPDATE billing_upgrade_synthetic_provider_steps SET status='FAILED',response=$3::jsonb
        WHERE "operationId"=$1 AND "organizationId"=$2 AND step='REPLACEMENT_CANCELLATION' AND status='INTENT'`,
      [op.id, actor.organizationId, JSON.stringify({ status: canceled.status, outcome: "NOT_CANCELED_AUTHORIZATION_MAY_HAVE_COMPLETED" })]);
      throw new SyntheticUpgradeError(409, canceled.status === "payment_received"
        ? "RAZORPAY_CONFIRMED_UPGRADE_PAYMENT; CHECK_BILLING_STATUS"
        : "RAZORPAY_REPORTS_CHECKOUT_AS_AUTHORIZED; CHECK_BILLING_STATUS");
    }

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const locked = await client.query(`SELECT status FROM billing_upgrade_synthetic_operations
        WHERE id=$1 AND "organizationId"=$2 AND "executionClass"=$3 FOR UPDATE`, [op.id, actor.organizationId, this.executionClass]);
      if (!locked.rowCount || !["REPLACEMENT_CREATED", "AWAITING_AUTHORIZATION", "RECONCILIATION_REQUIRED"].includes(locked.rows[0].status)) {
        throw new SyntheticUpgradeError(409, "UPGRADE_STATE_CHANGED_DURING_CHECKOUT_CANCELLATION");
      }
      await client.query(`UPDATE billing_upgrade_synthetic_provider_steps SET status='CONFIRMED',response=$3::jsonb,"confirmedAt"=clock_timestamp()
        WHERE "operationId"=$1 AND "organizationId"=$2 AND step='REPLACEMENT_CANCELLATION' AND status IN ('INTENT','AMBIGUOUS','FAILED')`,
      [op.id, actor.organizationId, JSON.stringify({ replacementSubscriptionId: op.replacementSubscriptionId, status: canceled.status, canceled: true })]);
      if (op.reservationId) await client.query(`UPDATE billing_upgrade_synthetic_credit_reservations
        SET status='RELEASED',"releasedAt"=clock_timestamp() WHERE id=$1 AND "organizationId"=$2 AND "operationId"=$3 AND status='RESERVED'`,
      [op.reservationId, actor.organizationId, op.id]);
      await client.query(`UPDATE billing_upgrade_synthetic_operations SET status='FAILED',"lastErrorCode"='CHECKOUT_DISMISSED',"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND "executionClass"=$3`, [op.id, actor.organizationId, this.executionClass]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
    return this.operationView(actor, op.id);
  }

  async completeAuthorization(actor: SyntheticUpgradeActor, operationId: string, input: { paymentId: string; subscriptionId: string; signature: string }) {
    this.requireEnabled(); await this.quotes.assertDisposableDatabase();
    const op = await this.loadOperation(actor, operationId);
    if (!op.replacementSubscriptionId) throw new SyntheticUpgradeError(409, "REPLACEMENT_SUBSCRIPTION_NOT_CREATED");
    if (input.subscriptionId !== op.replacementSubscriptionId) throw new SyntheticUpgradeError(409, "AUTHORIZATION_SUBSCRIPTION_MISMATCH");
    const q = await this.loadQuote(actor.organizationId, op.quoteId);
    if (op.orderId) return this.checkoutView(actor.organizationId, op);
    if (op.status !== "REPLACEMENT_CREATED" && op.status !== "AWAITING_AUTHORIZATION" && op.status !== "AUTHORIZED" && op.status !== "COMPLETED") {
      throw new SyntheticUpgradeError(409, "UPGRADE_STATE_NOT_AWAITING_AUTHORIZATION");
    }

    // Reject unauthenticated callback noise before writing a one-per-operation
    // journal record; an invalid signature must not poison a valid authorization.
    if (!verifyCheckoutSignature({ paymentId: input.paymentId, subscriptionId: input.subscriptionId, signature: input.signature,
      keySecret: process.env.RAZORPAY_KEY_SECRET ?? "" })) throw new SyntheticUpgradeError(400, "CHECKOUT_SIGNATURE_INVALID");
    if (op.status === "COMPLETED") {
      const priorAuthorization = await this.pool.query<{ request: Record<string, unknown> }>(`SELECT request
        FROM billing_upgrade_synthetic_provider_steps WHERE "operationId"=$1 AND "organizationId"=$2
          AND step='MANDATE_AUTHORIZATION' AND status='CONFIRMED'`, [op.id, actor.organizationId]);
      if (priorAuthorization.rows[0]?.request.checkoutPaymentId === input.paymentId) return this.operationView(actor, op.id);
      throw new SyntheticUpgradeError(409, "UPGRADE_ALREADY_COMPLETED_WITH_DIFFERENT_CHECKOUT_PAYMENT");
    }

    const persisted = await this.pool.query(`INSERT INTO billing_upgrade_synthetic_provider_steps
      (id,"organizationId","operationId",step,"idempotencyKey",status,request)
      VALUES ($1,$2,$3,'MANDATE_AUTHORIZATION',$4,'INTENT',$5::jsonb)
      ON CONFLICT ("operationId",step) DO NOTHING`,
    [randomUUID(), actor.organizationId, op.id, `${op.id}:mandate-authorization`, JSON.stringify({ subscriptionId: op.replacementSubscriptionId, checkoutPaymentId: input.paymentId })]);
    const authorizationStep = persisted.rowCount ? null : await this.pool.query<{ status: string; request: Record<string, unknown> }>(
      `SELECT status,request FROM billing_upgrade_synthetic_provider_steps WHERE "operationId"=$1 AND "organizationId"=$2 AND step='MANDATE_AUTHORIZATION'`,
      [op.id, actor.organizationId]);
    if (!persisted.rowCount && (authorizationStep?.rows[0]?.request.checkoutPaymentId !== input.paymentId || !["INTENT", "CONFIRMED"].includes(authorizationStep.rows[0].status))) {
      const status = await this.operationView(actor, op.id);
      if ((status.status === "AUTHORIZED" || status.status === "AWAITING_PAYMENT") && op.orderId) return this.checkoutView(actor.organizationId, op);
      throw new SyntheticUpgradeError(409, "AUTHORIZATION_INTENT_ALREADY_IN_PROGRESS");
    }
    let authorization;
    try { authorization = await this.provider.verifyMandateAuthorization({ operationId: op.id, replacementSubscriptionId: op.replacementSubscriptionId }); }
    catch (error) {
      await this.markStepAndOperation(op.id, actor.organizationId, "MANDATE_AUTHORIZATION", "AUTHORIZATION_STATE_AMBIGUOUS", true);
      throw new SyntheticUpgradeError(503, "AUTHORIZATION_STATE_AMBIGUOUS");
    }
    if (!authorization.authorized) {
      await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='AWAITING_AUTHORIZATION',"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND status IN ('REPLACEMENT_CREATED','AWAITING_AUTHORIZATION')`, [op.id, actor.organizationId]);
      return this.operationView(actor, op.id);
    }
    const unexpected = await this.provider.assertNoUnexpectedReplacementCollection(op.replacementSubscriptionId, q.destinationPriceMinor);
    if (!unexpected) {
      await this.markStepAndOperation(op.id, actor.organizationId, "MANDATE_AUTHORIZATION", "UNEXPECTED_FULL_PRICE_COLLECTION", false);
      throw new SyntheticUpgradeError(409, "UNEXPECTED_FULL_PRICE_COLLECTION");
    }
    await this.pool.query(`UPDATE billing_upgrade_synthetic_provider_steps SET status='CONFIRMED',response=$3::jsonb,"confirmedAt"=COALESCE("confirmedAt",clock_timestamp())
      WHERE "operationId"=$1 AND "organizationId"=$2 AND step='MANDATE_AUTHORIZATION' AND status IN ('INTENT','CONFIRMED')`,
    [op.id, actor.organizationId, JSON.stringify({ authorized: true, checkoutPaymentId: input.paymentId, paymentAttribution: "MANDATE_ONLY_NOT_DIFFERENTIAL" })]);
    await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='AUTHORIZED',"updatedAt"=clock_timestamp()
      WHERE id=$1 AND "organizationId"=$2 AND status IN ('REPLACEMENT_CREATED','AWAITING_AUTHORIZATION')`, [op.id, actor.organizationId]);
    if (q.snapshot?.collectionStrategy === "ONE_RAZORPAY_SUBSCRIPTION_CHECKOUT_WITH_UPFRONT_DIFFERENTIAL") {
      if (Number(q.payableMinor) === 0) return this.cancelAndFinalize(actor, op.id);
      const upfront = await this.provider.verifyUpfrontDifferentialPayment({
        replacementSubscriptionId: op.replacementSubscriptionId,
        callbackPaymentId: input.paymentId,
        expectedDestinationPlanId: q.destinationPlanId,
        amountMinor: Number(q.payableMinor),
        currency: "INR",
      });
      if (!upfront) {
        await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='AWAITING_PAYMENT',"updatedAt"=clock_timestamp()
          WHERE id=$1 AND "organizationId"=$2 AND status='AUTHORIZED'`, [op.id, actor.organizationId]);
        return { ...(await this.operationView(actor, op.id)), recovery: "UPFRONT_DIFFERENTIAL_CAPTURE_PENDING" };
      }
      return this.persistSubscriptionCheckoutDifferential(actor, op, q, upfront);
    }
    if (q.payableMinor === 0) return this.cancelAndFinalize(actor, op.id);
    return this.createDifferentialOrder(actor, op, q);
  }

  private async persistSubscriptionCheckoutDifferential(
    actor: SyntheticUpgradeActor,
    op: UpgradeOperation,
    q: any,
    verified: Awaited<ReturnType<RazorpayReplacementUpgradeProvider["verifyUpfrontDifferentialPayment"]>>,
  ) {
    if (!verified) return this.operationView(actor, op.id);
    const { payment, invoice } = verified;
    if (invoice.subscriptionId !== op.replacementSubscriptionId || invoice.paymentId !== payment.id ||
        invoice.status !== "paid" || invoice.amountPaid !== Number(q.payableMinor) ||
        invoice.currency !== q.currency ||
        (payment.subscription_id != null && payment.subscription_id !== op.replacementSubscriptionId) ||
        payment.invoice_id !== invoice.id || payment.amount !== Number(q.payableMinor) || payment.currency !== q.currency ||
        payment.status !== "captured" || payment.captured !== true || payment.amount_refunded !== 0) {
      throw new SyntheticUpgradeError(409, "UPFRONT_DIFFERENTIAL_ATTRIBUTION_MISMATCH");
    }
    const capturedAt = payment.capturedAt ?? invoice.paidAt ?? null;
    if (!capturedAt || !Number.isFinite(capturedAt.getTime())) {
      await this.markStepAndOperation(op.id, actor.organizationId, "DIFFERENTIAL_PAYMENT_VERIFY", "CAPTURE_TIME_UNAVAILABLE", false,
        "AWAITING_PAYMENT", true);
      return { ...(await this.operationView(actor, op.id)), recovery: "UPFRONT_DIFFERENTIAL_CAPTURE_TIME_PENDING" };
    }
    const evidenceFingerprint = createHash("sha256").update(JSON.stringify({
      executionClass: this.executionClass, organizationId: actor.organizationId, operationId: op.id,
      quoteFingerprint: q.quoteFingerprint, replacementSubscriptionId: op.replacementSubscriptionId,
      invoiceId: invoice.id, paymentId: payment.id, amountMinor: payment.amount, currency: payment.currency,
      capturedAt: capturedAt.toISOString(),
    })).digest("hex");
    const intent = await this.pool.query(`INSERT INTO billing_upgrade_synthetic_provider_steps
      (id,"organizationId","operationId",step,"idempotencyKey",status,request)
      VALUES ($1,$2,$3,'DIFFERENTIAL_PAYMENT_VERIFY',$4,'INTENT',$5::jsonb)
      ON CONFLICT ("operationId",step) DO NOTHING`,
    [randomUUID(), actor.organizationId, op.id, `${op.id}:payment-verify`, JSON.stringify({
      replacementSubscriptionId: op.replacementSubscriptionId, invoiceId: invoice.id, paymentId: payment.id,
      amountMinor: payment.amount, currency: payment.currency,
    })]);
    if (intent.rowCount !== 1) {
      const existing = await this.pool.query<{ status: string; request: Record<string, unknown> }>(
        `SELECT status,request FROM billing_upgrade_synthetic_provider_steps WHERE "operationId"=$1 AND "organizationId"=$2 AND step='DIFFERENTIAL_PAYMENT_VERIFY'`,
        [op.id, actor.organizationId]);
      const prior = existing.rows[0];
      if (prior?.status === "CONFIRMED" && prior.request.paymentId === payment.id) {
        const latest = await this.loadOperation(actor, op.id);
        if (latest.status === "COMPLETED" || latest.status === "PAYMENT_CAPTURED" || latest.status === "CANCELLATION_PENDING" || latest.status === "SOURCE_CANCELLED") {
          return this.cancelAndFinalize(actor, op.id, evidenceFingerprint);
        }
      }
      if (prior?.request.paymentId !== payment.id || !["INTENT", "FAILED"].includes(String(prior?.status))) {
        throw new SyntheticUpgradeError(409, "PAYMENT_VERIFICATION_ALREADY_IN_PROGRESS_OR_COMPLETED");
      }
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const locked = await client.query(`SELECT id FROM billing_upgrade_synthetic_operations WHERE id=$1 AND "organizationId"=$2
        AND "executionClass"=$3 AND status IN ('AUTHORIZED','AWAITING_PAYMENT') AND "replacementSubscriptionId"=$4 FOR UPDATE`,
      [op.id, actor.organizationId, this.executionClass, op.replacementSubscriptionId]);
      if (locked.rowCount !== 1) throw new SyntheticUpgradeError(409, "PAYMENT_FINALIZATION_RACE");
      await client.query(`UPDATE billing_upgrade_synthetic_provider_steps SET status='CONFIRMED',response=$3::jsonb,
          "confirmedAt"=COALESCE("confirmedAt",clock_timestamp())
        WHERE "operationId"=$1 AND "organizationId"=$2 AND step='DIFFERENTIAL_PAYMENT_VERIFY' AND status IN ('INTENT','FAILED')`,
      [op.id, actor.organizationId, JSON.stringify({ paymentId: payment.id, invoiceId: invoice.id,
        capturedAt: capturedAt.toISOString(), evidenceFingerprint, paymentAttribution: "RAZORPAY_SUBSCRIPTION_UPFRONT_ADDON" })]);
      if (this.executionClass !== "RAZORPAY_TEST_MODE") {
        await client.query(`INSERT INTO billing_upgrade_synthetic_payments
          (id,"organizationId","operationId","quoteId","amountMinor",currency,status,"capturedAt","providerPaymentId","syntheticOnly")
          VALUES ($1,$2,$3,$4,$5,$6,'CAPTURED',$7,$8,TRUE) ON CONFLICT ("operationId") DO NOTHING`,
        [randomUUID(), actor.organizationId, op.id, op.quoteId, Number(q.payableMinor), q.currency, capturedAt, payment.id]);
      }
      await client.query(`INSERT INTO payment_transactions
        (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,
         "providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,$5,$6,$7,'SUCCEEDED',$8,$9,$10::jsonb,clock_timestamp(),clock_timestamp())
        ON CONFLICT ("razorpayPaymentId") DO NOTHING`,
      [randomUUID(), actor.organizationId, op.subscriptionId, `razorpay-mock-upgrade:${op.id}`, payment.id,
        Number(q.payableMinor), q.currency, payment.createdAt ?? capturedAt, capturedAt,
        JSON.stringify({ syntheticOnly: this.executionClass !== "RAZORPAY_TEST_MODE", executionClass: this.executionClass,
          operationId: op.id, quoteId: op.quoteId, id: payment.id, status: "captured", captured_at: capturedAt.toISOString(),
          amount: Number(q.payableMinor), currency: q.currency, subscription_id: op.replacementSubscriptionId,
          subscription_plan_id: q.destinationPlanId, invoice_id: invoice.id, invoice_status: invoice.status,
          invoice_short_url: invoice.shortUrl ?? null, invoice_document_type: "PROVIDER_INVOICE", amount_refunded: payment.amount_refunded ?? 0,
          refund_status: payment.refund_status ?? "none", method: payment.method ?? "unknown",
          captureEvidenceSource: payment.capturedAt ? "PROVIDER_PAYMENT_CAPTURE_TIMESTAMP" : "PROVIDER_PAID_INVOICE_TIMESTAMP" })]);
      const persisted = await client.query<{ id: string }>(`SELECT id FROM payment_transactions
        WHERE "organizationId"=$1 AND "razorpayPaymentId"=$2 AND status='SUCCEEDED'`, [actor.organizationId, payment.id]);
      if (persisted.rowCount !== 1) throw new SyntheticUpgradeError(409, "CAPTURED_PAYMENT_RECORD_MISSING");
      await persistImmutableBillingPaymentContext(client, {
        paymentId: persisted.rows[0]!.id, organizationId: actor.organizationId, purpose: "UPGRADE",
        executionClass: this.executionClass, providerPaymentId: payment.id, providerSubscriptionId: op.replacementSubscriptionId,
        providerPlanId: q.destinationPlanId, providerOrderId: null, planPriceId: q.destinationPlanPriceId,
        servicePeriodStart: q.periodStart, servicePeriodEnd: q.periodEnd, source: "UPGRADE_DIFFERENTIAL_SUBSCRIPTION_CHECKOUT_VERIFICATION",
        upgrade: { operationId: op.id, sourcePlanPriceId: q.sourcePlanPriceId, destinationPlanPriceId: q.destinationPlanPriceId,
          sourcePaymentId: q.sourcePaymentProviderId, reservedCreditMinor: Number(q.sourceCreditMinor),
          differentialMinor: Number(q.payableMinor), creditReservationId: op.reservationId },
      });
      await client.query(`UPDATE billing_upgrade_synthetic_operations SET status='PAYMENT_CAPTURED',"paymentId"=$3,"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND status IN ('AUTHORIZED','AWAITING_PAYMENT')`, [op.id, actor.organizationId, payment.id]);
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
    finally { client.release(); }
    return this.cancelAndFinalize(actor, op.id, evidenceFingerprint);
  }

  async completePayment(actor: SyntheticUpgradeActor, operationId: string, input: { orderId: string; paymentId: string; signature?: string; webhookEventId?: string }) {
    this.requireEnabled(); await this.quotes.assertDisposableDatabase();
    const op = await this.loadOperation(actor, operationId);
    if (op.paymentId && op.paymentId === input.paymentId) return this.operationView(actor, op.id);
    if (!op.orderId || op.orderId !== input.orderId) throw new SyntheticUpgradeError(409, "ORDER_IDENTITY_MISMATCH");
    if (op.status === "COMPLETED") return this.operationView(actor, op.id);
    if (op.status === "PAYMENT_CAPTURED" || op.status === "SOURCE_CANCELLED") return this.cancelAndFinalize(actor, op.id);
    if (op.status !== "AWAITING_PAYMENT") throw new SyntheticUpgradeError(409, "UPGRADE_STATE_NOT_AWAITING_PAYMENT");
    const q = await this.loadQuote(actor.organizationId, op.quoteId);
    // As with mandate Checkout, validate the signature before consuming the
    // unique verification-step slot so malformed callback traffic is retryable.
    if (!input.webhookEventId && (!input.signature || !verifyOrderSignature({ orderId: op.orderId, paymentId: input.paymentId, signature: input.signature,
      keySecret: process.env.RAZORPAY_KEY_SECRET ?? "" }))) throw new SyntheticUpgradeError(400, "CHECKOUT_SIGNATURE_INVALID");
    let webhookVerified = false;
    let webhookCapturedAt: Date | null = null;
    if (input.webhookEventId) {
      const event = await this.pool.query<{ payload: any; event: string }>(`SELECT id,payload,event FROM billing_upgrade_razorpay_mock_webhook_events
        WHERE id=$1 AND "organizationId"=$2 AND "operationId"=$3 AND status='PROCESSING' AND event IN ('payment.captured','order.paid')`,
      [input.webhookEventId, actor.organizationId, op.id]);
      webhookVerified = event.rowCount === 1;
      if (!webhookVerified) throw new SyntheticUpgradeError(403, "WEBHOOK_EVENT_NOT_VERIFIED_OR_CLAIMED");
      const providerEventSeconds = event.rows[0]?.payload?.created_at;
      if (Number.isSafeInteger(providerEventSeconds) && providerEventSeconds > 0) {
        webhookCapturedAt = new Date(providerEventSeconds * 1000);
        if (!Number.isFinite(webhookCapturedAt.getTime())) webhookCapturedAt = null;
      }
    }
    const intent = await this.pool.query(`INSERT INTO billing_upgrade_synthetic_provider_steps
      (id,"organizationId","operationId",step,"idempotencyKey",status,request)
      VALUES ($1,$2,$3,'DIFFERENTIAL_PAYMENT_VERIFY',$4,'INTENT',$5::jsonb)
      ON CONFLICT ("operationId",step) DO NOTHING`,
    [randomUUID(), actor.organizationId, op.id, `${op.id}:payment-verify`, JSON.stringify({ orderId: input.orderId, paymentId: input.paymentId,
      callbackSignatureHash: input.signature ? createHash("sha256").update(input.signature).digest("hex") : null, webhookEventId: input.webhookEventId ?? null })]);
    const priorIntent = intent.rowCount === 1 ? null : await this.pool.query<{ status: string; request: Record<string, unknown> }>(
      `SELECT status,request FROM billing_upgrade_synthetic_provider_steps WHERE "operationId"=$1 AND "organizationId"=$2 AND step='DIFFERENTIAL_PAYMENT_VERIFY'`,
      [op.id, actor.organizationId]);
    if (!intent.rowCount && (priorIntent?.rows[0]?.request.paymentId !== input.paymentId || !["INTENT", "CONFIRMED", "FAILED"].includes(priorIntent.rows[0].status))) {
      throw new SyntheticUpgradeError(409, "PAYMENT_VERIFICATION_ALREADY_IN_PROGRESS_OR_COMPLETED");
    }
    if (!intent.rowCount && priorIntent?.rows[0]?.status === "FAILED") {
      await this.pool.query(`UPDATE billing_upgrade_synthetic_provider_steps SET status='INTENT',response=NULL
        WHERE "operationId"=$1 AND "organizationId"=$2 AND step='DIFFERENTIAL_PAYMENT_VERIFY' AND status='FAILED'`, [op.id, actor.organizationId]);
    }
    let verified;
    try {
      verified = await this.provider.verifyDifferentialPayment({ operationId: op.id, organizationId: actor.organizationId,
        persistedOrderId: op.orderId, replacementSubscriptionId: op.replacementSubscriptionId, expectedDestinationPlanId: q.destinationPlanId,
        quoteFingerprint: q.quoteFingerprint, paymentId: input.paymentId, signature: input.signature, webhookVerified,
        amountMinor: q.payableMinor, currency: "INR" });
    } catch (error) {
      const code = error instanceof RazorpayReplacementUpgradeError ? error.code : "PAYMENT_VERIFICATION_FAILED";
      const capturePending = code === "PAYMENT_NOT_CAPTURED";
      await this.markStepAndOperation(op.id, actor.organizationId, "DIFFERENTIAL_PAYMENT_VERIFY", code, false,
        capturePending ? "AWAITING_PAYMENT" : "RECONCILIATION_REQUIRED", capturePending);
      throw new SyntheticUpgradeError(409, code);
    }
    if (verified.invoice && (verified.invoice.paymentId !== verified.payment.id || verified.invoice.subscriptionId !== op.replacementSubscriptionId ||
        verified.invoice.status !== "paid" || verified.invoice.amountPaid !== verified.payment.amount)) {
      await this.markStepAndOperation(op.id, actor.organizationId, "DIFFERENTIAL_PAYMENT_VERIFY", "PAYMENT_INVOICE_ATTRIBUTION_MISMATCH", false);
      throw new SyntheticUpgradeError(409, "PAYMENT_INVOICE_ATTRIBUTION_MISMATCH");
    }
    // Prefer a direct provider capture timestamp when the provider supplies it,
    // then its paid invoice timestamp, then the signed provider webhook event
    // timestamp. Payment creation time and local wall clock are never substitutes.
    const capturedAt = verified.payment.capturedAt ?? verified.invoice?.paidAt ?? webhookCapturedAt;
    if (!capturedAt || !Number.isFinite(capturedAt.getTime())) {
      await this.markStepAndOperation(op.id, actor.organizationId, "DIFFERENTIAL_PAYMENT_VERIFY", "CAPTURE_TIME_UNAVAILABLE", false, "AWAITING_PAYMENT", true);
      throw new SyntheticUpgradeError(409, "CAPTURE_TIME_UNAVAILABLE");
    }
    const evidenceFingerprint = createHash("sha256").update(JSON.stringify({
      executionClass: this.executionClass, organizationId: actor.organizationId, operationId: op.id, quoteFingerprint: q.quoteFingerprint,
      orderId: op.orderId, paymentId: verified.payment.id, amountMinor: verified.payment.amount,
      currency: verified.payment.currency, capturedAt: capturedAt.toISOString(),
    })).digest("hex");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const locked = await client.query(`SELECT id FROM billing_upgrade_synthetic_operations WHERE id=$1 AND "organizationId"=$2
        AND "executionClass"=$3 AND status='AWAITING_PAYMENT' AND "orderId"=$4 FOR UPDATE`, [op.id, actor.organizationId, this.executionClass, op.orderId]);
      if (locked.rowCount !== 1) throw new SyntheticUpgradeError(409, "PAYMENT_FINALIZATION_RACE");
      await client.query(`UPDATE billing_upgrade_synthetic_provider_steps SET status='CONFIRMED',response=$3::jsonb,"confirmedAt"=clock_timestamp()
        WHERE "operationId"=$1 AND "organizationId"=$2 AND step='DIFFERENTIAL_PAYMENT_VERIFY' AND status='INTENT'`,
      [op.id, actor.organizationId, JSON.stringify({ paymentId: verified.payment.id, orderId: op.orderId, capturedAt: capturedAt.toISOString(), evidenceFingerprint })]);
      if (this.executionClass !== "RAZORPAY_TEST_MODE") {
        await client.query(`INSERT INTO billing_upgrade_synthetic_payments
          (id,"organizationId","operationId","quoteId","amountMinor",currency,status,"capturedAt","providerPaymentId","syntheticOnly")
          VALUES ($1,$2,$3,$4,$5,$6,'CAPTURED',$7,$8,TRUE)`,
        [randomUUID(), actor.organizationId, op.id, op.quoteId, q.payableMinor, q.currency, capturedAt, verified.payment.id]);
      }
      await client.query(`INSERT INTO payment_transactions
        (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,
         "providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,$5,$6,$7,'SUCCEEDED',$8,$9,$10::jsonb,clock_timestamp(),clock_timestamp())`,
      [randomUUID(), actor.organizationId, op.subscriptionId, `razorpay-mock-upgrade:${op.id}`, verified.payment.id, q.payableMinor, q.currency,
        verified.payment.createdAt, capturedAt, JSON.stringify({ syntheticOnly: this.executionClass !== "RAZORPAY_TEST_MODE", executionClass: this.executionClass, operationId: op.id,
          quoteId: op.quoteId, orderId: op.orderId, id: verified.payment.id, status: "captured", captured_at: capturedAt.toISOString(),
          amount: q.payableMinor, currency: q.currency, order_id: op.orderId, invoice_id: verified.payment.invoice_id ?? null,
          amount_refunded: verified.payment.amount_refunded ?? 0, method: verified.payment.method ?? "unknown",
          captureEvidenceSource: verified.payment.capturedAt ? "PROVIDER_PAYMENT_CAPTURE_TIMESTAMP" : verified.invoice?.paidAt ? "PROVIDER_PAID_INVOICE_TIMESTAMP" : "SIGNED_PROVIDER_WEBHOOK_EVENT_TIMESTAMP" })]);
      await persistImmutableBillingPaymentContext(client, {
        paymentId: (await client.query<{ id: string }>(`SELECT id FROM payment_transactions WHERE "organizationId"=$1 AND "razorpayPaymentId"=$2`,
          [actor.organizationId,verified.payment.id])).rows[0]!.id,
        organizationId: actor.organizationId, purpose: "UPGRADE", executionClass: this.executionClass,
        providerPaymentId: verified.payment.id, providerSubscriptionId: op.replacementSubscriptionId,
        providerPlanId: q.destinationPlanId, providerOrderId: op.orderId, planPriceId: q.destinationPlanPriceId,
        servicePeriodStart: q.periodStart, servicePeriodEnd: q.periodEnd, source: "UPGRADE_DIFFERENTIAL_PAYMENT_VERIFICATION",
        upgrade: { operationId: op.id, sourcePlanPriceId: q.sourcePlanPriceId, destinationPlanPriceId: q.destinationPlanPriceId,
          sourcePaymentId: q.sourcePaymentProviderId, reservedCreditMinor: q.sourceCreditMinor, differentialMinor: q.payableMinor,
          creditReservationId: op.reservationId },
      });
      await client.query(`UPDATE billing_upgrade_synthetic_operations SET status='PAYMENT_CAPTURED',"paymentId"=$3,"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2`, [op.id, actor.organizationId, verified.payment.id]);
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
    finally { client.release(); }
    return this.cancelAndFinalize(actor, op.id, evidenceFingerprint);
  }

  async status(actor: SyntheticUpgradeActor, operationId: string) {
    let operation = await this.loadOperation(actor, operationId);
    if (operation.status === "AWAITING_PAYMENT" && !operation.orderId && operation.replacementSubscriptionId) {
      const quote = await this.loadQuote(actor.organizationId, operation.quoteId);
      if (quote.snapshot?.collectionStrategy === "ONE_RAZORPAY_SUBSCRIPTION_CHECKOUT_WITH_UPFRONT_DIFFERENTIAL") {
        const auth = await this.pool.query<{ request: Record<string, unknown> }>(`SELECT request
          FROM billing_upgrade_synthetic_provider_steps WHERE "operationId"=$1 AND "organizationId"=$2
            AND step='MANDATE_AUTHORIZATION' AND status='CONFIRMED'`, [operation.id, actor.organizationId]);
        const callbackPaymentId = auth.rows[0]?.request.checkoutPaymentId;
        if (typeof callbackPaymentId === "string" && /^pay_[A-Za-z0-9]+$/.test(callbackPaymentId)) {
          try {
            await this.tryFinalizeSubscriptionCheckoutPayment(actor, operation, quote, callbackPaymentId);
            operation = await this.loadOperation(actor, operationId);
          } catch {
            return { ...(await this.operationView(actor, operationId)), recovery: "UPFRONT_PAYMENT_READBACK_PENDING" };
          }
        }
      }
    }
    // Checkout credentials are reconstructed from the persisted quote and
    // order identity after refresh; the browser never supplies either value.
    // Without this, an AWAITING_PAYMENT operation was durable but not
    // resumable by the Buyer UI after navigation or a lost response.
    if (operation.orderId && (operation.status === "AUTHORIZED" || operation.status === "AWAITING_PAYMENT")) {
      return this.checkoutView(actor.organizationId, operation);
    }
    return this.operationView(actor, operationId);
  }

  private async tryFinalizeSubscriptionCheckoutPayment(actor: SyntheticUpgradeActor, op: UpgradeOperation, q: any, callbackPaymentId: string) {
    const upfront = await this.provider.verifyUpfrontDifferentialPayment({ replacementSubscriptionId: op.replacementSubscriptionId!,
      callbackPaymentId, expectedDestinationPlanId: q.destinationPlanId, amountMinor: Number(q.payableMinor), currency: "INR" });
    if (!upfront) return this.operationView(actor, op.id);
    return this.persistSubscriptionCheckoutDifferential(actor, op, q, upfront);
  }

  async receiveWebhook(rawBody: Buffer, signature: string, providerEventId: string, secret: string) {
    this.requireEnabled(); await this.quotes.assertDisposableDatabase();
    if (!/^evt_[A-Za-z0-9]+$/.test(providerEventId) || !verifyWebhookSignature({ rawBody, signature, secrets: [secret] })) {
      throw new SyntheticUpgradeError(401, "WEBHOOK_SIGNATURE_INVALID");
    }
    let payload: any;
    try { payload = JSON.parse(rawBody.toString("utf8")); } catch { throw new SyntheticUpgradeError(400, "WEBHOOK_PAYLOAD_INVALID"); }
    const eventName = payload?.event;
    if (!(["payment.captured", "order.paid"] as string[]).includes(eventName)) throw new SyntheticUpgradeError(400, "WEBHOOK_EVENT_UNSUPPORTED");
    const entity = eventName === "order.paid" ? payload?.payload?.order?.entity : payload?.payload?.payment?.entity;
    const payment = eventName === "order.paid" ? payload?.payload?.payment?.entity : entity;
    const orderId = payment?.order_id ?? entity?.id;
    const paymentId = payment?.id;
    if (typeof orderId !== "string" || typeof paymentId !== "string") throw new SyntheticUpgradeError(400, "WEBHOOK_PAYMENT_ATTRIBUTION_MISSING");
    const found = await this.pool.query<{ id: string; organizationId: string }>(`SELECT id,"organizationId" FROM billing_upgrade_synthetic_operations
      WHERE "orderId"=$1 AND "executionClass"=$2`, [orderId, this.executionClass]);
    const operation = found.rows[0];
    if (!operation) throw new SyntheticUpgradeError(404, "WEBHOOK_ORDER_NOT_FOUND");
    const payloadHash = createHash("sha256").update(rawBody).digest("hex");
    const inserted = await this.pool.query(`INSERT INTO billing_upgrade_razorpay_mock_webhook_events
      (id,"organizationId","operationId","providerEventId",event,"payloadHash",payload,status)
      VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,'PENDING') ON CONFLICT ("providerEventId") DO NOTHING RETURNING id`,
    [randomUUID(), operation.organizationId, operation.id, providerEventId, eventName, payloadHash, JSON.stringify(payload)]);
    if (inserted.rowCount === 0) {
      const duplicate = await this.pool.query<{ id: string; payloadHash: string; status: string }>(`SELECT id,"payloadHash",status
        FROM billing_upgrade_razorpay_mock_webhook_events WHERE "providerEventId"=$1`, [providerEventId]);
      if (duplicate.rows[0]?.payloadHash !== payloadHash) throw new SyntheticUpgradeError(409, "WEBHOOK_EVENT_ID_PAYLOAD_CONFLICT");
      return { accepted: true, duplicate: true, status: duplicate.rows[0]?.status };
    }
    return { accepted: true, duplicate: false, status: "PENDING" };
  }

  async processPendingWebhooks(limit = 25) {
    this.requireEnabled(); await this.quotes.assertDisposableDatabase();
    const claimed = await this.pool.query<any>(`WITH picked AS (
        SELECT id FROM billing_upgrade_razorpay_mock_webhook_events
        WHERE status IN ('PENDING','FAILED') AND "availableAt"<=clock_timestamp()
          AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt"<=clock_timestamp())
        ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT $1
      ) UPDATE billing_upgrade_razorpay_mock_webhook_events e SET status='PROCESSING',attempts=e.attempts+1,
        "leaseToken"=$2,"leaseExpiresAt"=clock_timestamp()+interval '1 minute'
      FROM picked WHERE e.id=picked.id RETURNING e.id,e."organizationId",e."operationId",e.payload`, [limit, randomUUID()]);
    let processed = 0; let failed = 0;
    for (const event of claimed.rows) {
      try {
        const body = event.payload?.event === "order.paid" ? event.payload?.payload?.payment?.entity : event.payload?.payload?.payment?.entity;
        const opRes = await this.pool.query<{ actorUserId: string; orderId: string }>(`SELECT "actorUserId","orderId" FROM billing_upgrade_synthetic_operations
          WHERE id=$1 AND "organizationId"=$2 AND "executionClass"=$3`, [event.operationId, event.organizationId, this.executionClass]);
        const op = opRes.rows[0];
        if (!op || body?.order_id !== op.orderId) throw new Error("WEBHOOK_OPERATION_ATTRIBUTION_MISMATCH");
        await this.completePayment({ organizationId: event.organizationId, userId: op.actorUserId }, event.operationId,
          { orderId: body.order_id, paymentId: body.id, webhookEventId: event.id });
        await this.pool.query(`UPDATE billing_upgrade_razorpay_mock_webhook_events SET status='PROCESSED',"processedAt"=clock_timestamp(),
          "leaseToken"=NULL,"leaseExpiresAt"=NULL,"lastErrorCode"=NULL WHERE id=$1 AND status='PROCESSING'`, [event.id]);
        processed += 1;
      } catch (error) {
        await this.pool.query(`UPDATE billing_upgrade_razorpay_mock_webhook_events SET status='FAILED',"lastErrorCode"=$2,
          "availableAt"=clock_timestamp()+LEAST(interval '1 hour',interval '5 seconds'*power(2,LEAST(attempts,10))),
          "leaseToken"=NULL,"leaseExpiresAt"=NULL WHERE id=$1 AND status='PROCESSING'`,
        [event.id, String((error as Error)?.message ?? "WEBHOOK_PROCESSING_FAILED").slice(0,100)]);
        failed += 1;
      }
    }
    return { scanned: claimed.rowCount ?? 0, processed, failed };
  }

  async recoverBatch(limit = 25) {
    this.requireEnabled(); await this.quotes.assertDisposableDatabase();
    const webhooks = await this.processPendingWebhooks(limit);
    const recoverable = await this.pool.query<{ id: string; organizationId: string; actorUserId: string; status: string }>(`SELECT o.id,o."organizationId",o."actorUserId",o.status
      FROM billing_upgrade_synthetic_operations o
      LEFT JOIN billing_upgrade_synthetic_quotes q ON q.id=o."quoteId" AND q."organizationId"=o."organizationId"
      WHERE o."executionClass"=$1
        AND (o.status IN ('PAYMENT_CAPTURED','CANCELLATION_PENDING','SOURCE_CANCELLED') OR
          (o.status='AWAITING_PAYMENT' AND o."orderId" IS NULL AND o."replacementSubscriptionId" IS NOT NULL
            AND q.snapshot->>'collectionStrategy'='ONE_RAZORPAY_SUBSCRIPTION_CHECKOUT_WITH_UPFRONT_DIFFERENTIAL'))
      ORDER BY o."updatedAt" LIMIT $2`, [this.executionClass, limit]);
    let recovered = 0; let deferred = 0;
    for (const row of recoverable.rows) {
      try {
        const result = await this.reconcile({ organizationId: row.organizationId, userId: row.actorUserId }, row.id);
        if (result.status === "COMPLETED") recovered += 1;
        else deferred += 1;
      } catch { deferred += 1; }
    }
    const invoices = await this.quotes.processInvoiceOutbox(limit);
    return { webhookScanned: webhooks.scanned, webhooksProcessed: webhooks.processed, webhooksFailed: webhooks.failed,
      operationsScanned: recoverable.rowCount ?? 0, recovered, deferred, invoicesProcessed: invoices.processed, invoicesFailed: invoices.failed };
  }

  async reconcile(actor: SyntheticUpgradeActor, operationId: string) {
    this.requireEnabled(); await this.quotes.assertDisposableDatabase();
    const op = await this.loadOperation(actor, operationId);
    if (op.status === "RECONCILIATION_REQUIRED" && op.lastErrorCode &&
        ["SOURCE_PERIOD_MISMATCH", "SOURCE_NOT_ACTIVE_OR_PERIOD_UNKNOWN", "CHECKOUT_KEY_UNAVAILABLE", "SUBSCRIPTION_CREATE_REJECTED", "ORDER_CREATE_REJECTED"].includes(op.lastErrorCode)) {
      const released = await this.releaseCreditForProvenPreDispatchReplacementFailure(actor, op);
      if (released) return this.operationView(actor, op.id);
    }
    const completedCancellationRecovery = "COMPLETED_WITH_UNRESOLVED_SOURCE_CANCELLATION";
    if (op.status === "COMPLETED" || (op.status === "RECONCILIATION_REQUIRED" && op.lastErrorCode === completedCancellationRecovery)) {
      const q = await this.loadQuote(actor.organizationId, op.quoteId);
      if (op.replacementSubscriptionId && q.snapshot?.collectionStrategy !== "ONE_RAZORPAY_DIFFERENTIAL_ORDER_END_OF_TERM") {
        const step = await this.pool.query<{ status: string; sourceProviderSubscriptionId: string | null }>(`
          SELECT status,request->>'sourceProviderSubscriptionId' AS "sourceProviderSubscriptionId"
          FROM billing_upgrade_synthetic_provider_steps
          WHERE "operationId"=$1 AND "organizationId"=$2 AND step='SOURCE_CANCELLATION'
          FOR UPDATE`, [op.id,actor.organizationId]);
        const sourceProviderSubscriptionId = step.rows[0]?.sourceProviderSubscriptionId;
        if (!sourceProviderSubscriptionId || !/^sub_[A-Za-z0-9]+$/.test(sourceProviderSubscriptionId)) {
          await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='RECONCILIATION_REQUIRED',"lastErrorCode"=$3,"updatedAt"=clock_timestamp()
            WHERE id=$1 AND "organizationId"=$2 AND status IN ('COMPLETED','RECONCILIATION_REQUIRED')`, [op.id,actor.organizationId,completedCancellationRecovery]);
          return { ...(await this.operationView(actor,op.id)), recovery: "SOURCE_CANCELLATION_STEP_IDENTITY_MISSING" };
        }
        if (step.rows[0]!.status === "CONFIRMED") {
          if (op.status === "RECONCILIATION_REQUIRED" && op.lastErrorCode === completedCancellationRecovery) {
            const restored = await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='COMPLETED',"lastErrorCode"=NULL,"updatedAt"=clock_timestamp()
              WHERE id=$1 AND "organizationId"=$2 AND status='RECONCILIATION_REQUIRED' AND "lastErrorCode"=$3`, [op.id,actor.organizationId,completedCancellationRecovery]);
            if (restored.rowCount !== 1) return { ...(await this.operationView(actor,op.id)), recovery: "SOURCE_CANCELLATION_OPERATION_RESTORE_CONFLICT" };
          }
          const providerSnapshot = await this.refreshCompletedReplacementProviderSnapshot(actor, op, q);
          return { ...(await this.operationView(actor,op.id)), providerSnapshot };
        }
        await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='RECONCILIATION_REQUIRED',"lastErrorCode"=$3,"updatedAt"=clock_timestamp()
          WHERE id=$1 AND "organizationId"=$2 AND status='COMPLETED'`, [op.id,actor.organizationId,completedCancellationRecovery]);
        let source: Awaited<ReturnType<RazorpayReplacementUpgradeProvider["reconcileSubscription"]>>;
        try { source = await this.provider.reconcileSubscription(sourceProviderSubscriptionId); }
        catch {
          return { ...(await this.operationView(actor,op.id)), recovery: "SOURCE_CANCELLATION_READBACK_UNAVAILABLE" };
        }
        const confirmedByReadback = source.subscriptionId === sourceProviderSubscriptionId &&
          (source.status === "cancelled" || source.cancelAtCycleEnd === true ||
            (source.hasScheduledChanges && source.changeScheduledAt && source.changeScheduledAt.getTime() >= q.periodEnd.getTime()));
        if (!confirmedByReadback) return { ...(await this.operationView(actor,op.id)), recovery: "SOURCE_CANCELLATION_NOT_CONFIRMED" };
        const confirmed = await this.pool.query(`UPDATE billing_upgrade_synthetic_provider_steps
          SET status='CONFIRMED',response=$4::jsonb,"confirmedAt"=clock_timestamp()
          WHERE "operationId"=$1 AND "organizationId"=$2 AND step='SOURCE_CANCELLATION' AND status IN ('INTENT','AMBIGUOUS')
            AND request->>'sourceProviderSubscriptionId'=$3`, [op.id,actor.organizationId,sourceProviderSubscriptionId,
          JSON.stringify({ providerReadbackVerified:true,providerSubscriptionId:sourceProviderSubscriptionId,observedStatus:source.status,
            cancelAtCycleEnd:source.cancelAtCycleEnd === true,scheduledChangeAt:source.changeScheduledAt?.toISOString() ?? null,verifiedAt:new Date().toISOString() })]);
        if (confirmed.rowCount !== 1) return { ...(await this.operationView(actor,op.id)), recovery: "SOURCE_CANCELLATION_STEP_RECONCILIATION_REQUIRED" };
        const restored = await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='COMPLETED',"lastErrorCode"=NULL,"updatedAt"=clock_timestamp()
          WHERE id=$1 AND "organizationId"=$2 AND status='RECONCILIATION_REQUIRED' AND "lastErrorCode"=$3`, [op.id,actor.organizationId,completedCancellationRecovery]);
        if (restored.rowCount !== 1) return { ...(await this.operationView(actor,op.id)), recovery: "SOURCE_CANCELLATION_OPERATION_RESTORE_CONFLICT" };
        const providerSnapshot = await this.refreshCompletedReplacementProviderSnapshot(actor, op, q);
        return { ...(await this.operationView(actor,op.id)), recovery: "SOURCE_CANCELLATION_CONFIRMED_BY_READBACK", providerSnapshot };
      }
      return this.operationView(actor,op.id);
    }
    if (op.status === "AWAITING_PAYMENT" && !op.orderId && op.replacementSubscriptionId) {
      const q = await this.loadQuote(actor.organizationId, op.quoteId);
      if (q.snapshot?.collectionStrategy === "ONE_RAZORPAY_SUBSCRIPTION_CHECKOUT_WITH_UPFRONT_DIFFERENTIAL") {
        const authorization = await this.pool.query<{ request: Record<string, unknown> }>(`SELECT request
          FROM billing_upgrade_synthetic_provider_steps WHERE "operationId"=$1 AND "organizationId"=$2
            AND step='MANDATE_AUTHORIZATION' AND status='CONFIRMED'`, [op.id, actor.organizationId]);
        const callbackPaymentId = authorization.rows[0]?.request.checkoutPaymentId;
        if (typeof callbackPaymentId === "string" && /^pay_[A-Za-z0-9]+$/.test(callbackPaymentId)) {
          try {
            await this.tryFinalizeSubscriptionCheckoutPayment(actor, op, q, callbackPaymentId);
            return this.operationView(actor, op.id);
          } catch {
            return { ...(await this.operationView(actor, op.id)), recovery: "UPFRONT_PAYMENT_READBACK_PENDING" };
          }
        }
      }
    }
    if (op.status === "PAYMENT_CAPTURED" || op.status === "CANCELLATION_PENDING" || op.status === "SOURCE_CANCELLED") {
      if (op.status === "CANCELLATION_PENDING") {
        const q = await this.loadQuote(actor.organizationId, op.quoteId);
        const source = await this.provider.reconcileSubscription(q.sourceProviderSubscriptionId);
        let cancelConfirmed = source.status === "cancelled" || source.cancelAtCycleEnd === true ||
          (source.hasScheduledChanges && source.changeScheduledAt && source.changeScheduledAt.getTime() >= q.periodEnd.getTime());
        if (!cancelConfirmed) {
          const retriedCancel = await this.provider.cancelOldSubscription({
            operationId: op.id,
            idempotencyKey: `${op.id}:source-cancel-reconcile`,
            oldSubscriptionId: q.sourceProviderSubscriptionId,
          }).catch(() => ({ cancelled: false }));
          cancelConfirmed = retriedCancel.cancelled;
        }
        if (!cancelConfirmed) {
          return { ...(await this.operationView(actor, op.id)), recovery: "SOURCE_CANCELLATION_NOT_CONFIRMED" };
        }
        const stepUpdate = await this.pool.query(`UPDATE billing_upgrade_synthetic_provider_steps
          SET status='CONFIRMED',response=$4::jsonb,"confirmedAt"=clock_timestamp()
          WHERE "operationId"=$1 AND "organizationId"=$2 AND step='SOURCE_CANCELLATION' AND status IN ('INTENT','AMBIGUOUS')
            AND request->>'sourceProviderSubscriptionId'=$3`, [op.id, actor.organizationId, q.sourceProviderSubscriptionId,
          JSON.stringify({ providerReadbackVerified: true, providerSubscriptionId: q.sourceProviderSubscriptionId,
            observedStatus: source.status, cancelAtCycleEnd: source.cancelAtCycleEnd === true,
            scheduledChangeAt: source.changeScheduledAt?.toISOString() ?? null, verifiedAt: new Date().toISOString() })]);
        if (stepUpdate.rowCount !== 1) {
          const confirmed = await this.pool.query(`SELECT 1 FROM billing_upgrade_synthetic_provider_steps
            WHERE "operationId"=$1 AND "organizationId"=$2 AND step='SOURCE_CANCELLATION' AND status='CONFIRMED'
              AND request->>'sourceProviderSubscriptionId'=$3 AND response->>'providerReadbackVerified'='true'`,
          [op.id, actor.organizationId, q.sourceProviderSubscriptionId]);
          if (confirmed.rowCount !== 1) throw new SyntheticUpgradeError(409, "SOURCE_CANCELLATION_STEP_RECONCILIATION_REQUIRED");
        }
        await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='SOURCE_CANCELLED',"updatedAt"=clock_timestamp()
          WHERE id=$1 AND "organizationId"=$2 AND status='CANCELLATION_PENDING'`, [op.id, actor.organizationId]);
        return this.finalize(actor, op.id);
      }
      if (op.status === "PAYMENT_CAPTURED") return this.cancelAndFinalize(actor, op.id);
      if (op.status === "SOURCE_CANCELLED") return this.finalize(actor, op.id);
      await this.quotes.processInvoiceOutbox(10);
    }
    // An INTENT with no persisted provider result is deliberately never
    // dispatched again; GET/read-only reconciliation needs manual resolution.
    return { ...(await this.operationView(actor, op.id)), recovery: "NO_AMBIGUOUS_MUTATION_REDISPATCHED" };
  }

  private async refreshCompletedReplacementProviderSnapshot(actor: SyntheticUpgradeActor, op: UpgradeOperation, q: any) {
    if (!op.replacementSubscriptionId) return "NOT_APPLICABLE";
    const snapshot = await this.provider.reconcileSubscription(op.replacementSubscriptionId);
    if (snapshot.subscriptionId !== op.replacementSubscriptionId || snapshot.planId !== q.destinationPlanId) return "PROVIDER_IDENTITY_MISMATCH";
    const updated = await this.finalizer.reconcileRazorpayAdapterMockProviderSnapshot({
      organizationId: actor.organizationId, subscriptionId: op.subscriptionId, planPriceId: q.destinationPlanPriceId,
      providerSubscriptionId: snapshot.subscriptionId, status: snapshot.status,
      startAt: snapshot.startAt ?? null, chargeAt: snapshot.chargeAt ?? null, endedAt: snapshot.endedAt ?? null,
      paidCount: snapshot.paidCount ?? null, totalCount: snapshot.totalCount ?? null,
    });
    return updated ? { status: snapshot.status, subscriptionId: snapshot.subscriptionId, verified: true } : "LOCAL_SUBSCRIPTION_FENCE_MISMATCH";
  }

  /**
   * Resolve only explicitly allowlisted failures proven to occur before a provider
   * create call, or an explicit provider 4xx rejection. Legacy rows may say
   * AMBIGUOUS because older code mislabeled all errors; the exact persisted error
   * remains the evidence. Any replacement/order/payment or downstream step keeps
   * the reservation quarantined for manual reconciliation.
   */
  private async releaseCreditForProvenPreDispatchReplacementFailure(actor: SyntheticUpgradeActor, op: UpgradeOperation): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const locked = await client.query<any>(`SELECT o.status,o."lastErrorCode",o."replacementSubscriptionId",o."orderId",o."paymentId",o."reservationId",
          step.id AS "stepId",step.status AS "stepStatus",step.response,
          reservation.status AS "reservationStatus"
        FROM billing_upgrade_synthetic_operations o
        JOIN billing_upgrade_synthetic_provider_steps step ON step."operationId"=o.id AND step."organizationId"=o."organizationId"
          AND ((step.step='REPLACEMENT_CREATE' AND o."lastErrorCode" IN ('SOURCE_PERIOD_MISMATCH','SOURCE_NOT_ACTIVE_OR_PERIOD_UNKNOWN','SUBSCRIPTION_CREATE_REJECTED'))
            OR (step.step='DIFFERENTIAL_ORDER_CREATE' AND o."lastErrorCode" IN ('CHECKOUT_KEY_UNAVAILABLE','ORDER_CREATE_REJECTED')))
        LEFT JOIN billing_upgrade_synthetic_credit_reservations reservation ON reservation.id=o."reservationId" AND reservation."organizationId"=o."organizationId"
        WHERE o.id=$1 AND o."organizationId"=$2 AND o."executionClass"=$3 FOR UPDATE OF o,step`,
      [op.id, actor.organizationId, this.executionClass]);
      const row = locked.rows[0];
      if (!row || row.status !== "RECONCILIATION_REQUIRED" || row.replacementSubscriptionId || row.orderId || row.paymentId ||
          !["SOURCE_PERIOD_MISMATCH", "SOURCE_NOT_ACTIVE_OR_PERIOD_UNKNOWN", "CHECKOUT_KEY_UNAVAILABLE", "SUBSCRIPTION_CREATE_REJECTED", "ORDER_CREATE_REJECTED"].includes(row.lastErrorCode) ||
          !["FAILED", "AMBIGUOUS"].includes(row.stepStatus) || row.response?.errorCode !== row.lastErrorCode ||
          row.reservationStatus !== "RESERVED") {
        await client.query("ROLLBACK");
        return false;
      }
      const currentStep = row.response?.errorCode === "CHECKOUT_KEY_UNAVAILABLE" || row.response?.errorCode === "ORDER_CREATE_REJECTED"
        ? "DIFFERENTIAL_ORDER_CREATE" : "REPLACEMENT_CREATE";
      const laterSteps = await client.query(`SELECT 1 FROM billing_upgrade_synthetic_provider_steps WHERE "operationId"=$1 AND "organizationId"=$2 AND step<>$3 LIMIT 1`, [op.id, actor.organizationId, currentStep]);
      const payments = await client.query(`SELECT 1 FROM payment_transactions WHERE "organizationId"=$1 AND ("providerPayload"->>'operationId'=$2 OR "providerPayload"->'billingContext'->>'operationId'=$2) LIMIT 1`, [actor.organizationId, op.id]);
      const syntheticPayments = await client.query(`SELECT 1 FROM billing_upgrade_synthetic_payments WHERE "operationId"=$1 LIMIT 1`, [op.id]);
      const invoices = await client.query(`SELECT 1 FROM billing_upgrade_synthetic_invoice_outbox WHERE "operationId"=$1 LIMIT 1`, [op.id]);
      if (laterSteps.rowCount || payments.rowCount || syntheticPayments.rowCount || invoices.rowCount) {
        await client.query("ROLLBACK");
        return false;
      }
      const released = await client.query(`UPDATE billing_upgrade_synthetic_credit_reservations
        SET status='RELEASED',"releasedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND "operationId"=$3 AND status='RESERVED'`, [row.reservationId, actor.organizationId, op.id]);
      if (released.rowCount !== 1) throw new Error("PRE_DISPATCH_CREDIT_RELEASE_NOT_UNIQUE");
      await client.query(`UPDATE billing_upgrade_synthetic_provider_steps
        SET status='FAILED',response=COALESCE(response,'{}'::jsonb)||jsonb_build_object(
          'outcome',CASE WHEN $2 IN ('SUBSCRIPTION_CREATE_REJECTED','ORDER_CREATE_REJECTED') THEN 'CONFIRMED_REJECTION' ELSE 'PRE_DISPATCH_FAILURE' END,
          'recovery','CREDIT_RELEASED_AFTER_NO_PROVIDER_OBLIGATION','recoveredAt',clock_timestamp())
        WHERE id=$1 AND status IN ('FAILED','AMBIGUOUS')`, [row.stepId, row.lastErrorCode]);
      await client.query(`UPDATE billing_upgrade_synthetic_operations SET status='FAILED',"lastErrorCode"='PRE_DISPATCH_CREDIT_RELEASED',"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND status='RECONCILIATION_REQUIRED'`, [op.id, actor.organizationId]);
      await client.query(`INSERT INTO billing_upgrade_audit_events
        (id,"organizationId","eventType","actorUserId","idempotencyKey",details)
        VALUES ($1,$2,'PRE_DISPATCH_UPGRADE_CREDIT_RELEASED',$3,$4,$5::jsonb)
        ON CONFLICT ("idempotencyKey") DO NOTHING`, [randomUUID(), actor.organizationId, actor.userId,
        `pre-dispatch-credit-release:${op.id}`, JSON.stringify({ operationId: op.id, providerStep: row.lastErrorCode === "CHECKOUT_KEY_UNAVAILABLE" || row.lastErrorCode === "ORDER_CREATE_REJECTED"
          ? "DIFFERENTIAL_ORDER_CREATE" : "REPLACEMENT_CREATE", errorCode: row.lastErrorCode,
          evidence: "typed pre-dispatch failure or explicit provider rejection; no downstream steps or financial records" })]);
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }

  private async createDifferentialOrder(actor: SyntheticUpgradeActor, op: UpgradeOperation, q: any) {
    const intent = await this.pool.query(`INSERT INTO billing_upgrade_synthetic_provider_steps
      (id,"organizationId","operationId",step,"idempotencyKey",status,request)
      VALUES ($1,$2,$3,'DIFFERENTIAL_ORDER_CREATE',$4,'INTENT',$5::jsonb)
      ON CONFLICT ("operationId",step) DO NOTHING`,
    [randomUUID(), actor.organizationId, op.id, `${op.id}:differential-order`, JSON.stringify({ amountMinor: q.payableMinor, currency: q.currency, quoteFingerprint: q.quoteFingerprint })]);
    if (intent.rowCount !== 1) throw new SyntheticUpgradeError(409, "ORDER_INTENT_ALREADY_EXISTS_NO_REDISPATCH");
    if (this.externalTestGuard?.reserveDifferentialOrder) {
      try {
        await this.externalTestGuard.reserveDifferentialOrder({
          organizationId: actor.organizationId,
          amountMinor: Number(q.payableMinor),
          idempotencyKey: `${op.id}:differential-order`,
        });
      } catch {
        await this.markStepAndOperation(op.id, actor.organizationId, "DIFFERENTIAL_ORDER_CREATE",
          "ORDER_NOT_DISPATCHED_EXPOSURE_GUARD", false);
        return this.operationView(actor, op.id);
      }
    }
    try {
      const created = await this.provider.createDifferentialOrder({ operationId: op.id, organizationId: actor.organizationId,
        replacementSubscriptionId: op.replacementSubscriptionId, amountMinor: q.payableMinor, currency: "INR",
        quoteFingerprint: q.quoteFingerprint, receipt: `upg-${op.id.replaceAll("-", "").slice(0, 28)}` });
      await this.pool.query(`UPDATE billing_upgrade_synthetic_provider_steps SET status='CONFIRMED',response=$3::jsonb,"confirmedAt"=clock_timestamp()
        WHERE "operationId"=$1 AND "organizationId"=$2 AND step='DIFFERENTIAL_ORDER_CREATE' AND status='INTENT'`,
      [op.id, actor.organizationId, JSON.stringify({ outcome: "CONFIRMED_SUCCESS", orderId: created.orderId, amountMinor: created.amountMinor, currency: created.currency })]);
      await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='AWAITING_PAYMENT',"orderId"=$3,"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND status IN ('AUTHORIZED','ACCEPTED')`, [op.id, actor.organizationId, created.orderId]);
    } catch (error) {
      const typed = error instanceof RazorpayReplacementUpgradeError ? error : null;
      await this.markStepAndOperation(op.id, actor.organizationId, "DIFFERENTIAL_ORDER_CREATE",
        typed?.code ?? "ORDER_CREATE_AMBIGUOUS", typed?.ambiguous ?? true, "RECONCILIATION_REQUIRED", false,
        typed?.outcome ?? "AMBIGUOUS_OUTCOME");
      return this.operationView(actor, op.id);
    }
    // Persist an idempotent handoff count before exposing Checkout credentials.
    // If this storage fails, no checkout is returned; status recovery retries
    // the same durable key without creating another Order.
    return this.checkoutView(actor.organizationId, await this.loadOperation(actor, op.id));
  }

  private async cancelAndFinalize(actor: SyntheticUpgradeActor, operationId: string, evidenceFingerprint?: string) {
    const op = await this.loadOperation(actor, operationId);
    if (op.status === "SOURCE_CANCELLED") return this.finalize(actor, operationId, evidenceFingerprint);
    const q = await this.loadQuote(actor.organizationId, op.quoteId);
    // For the annual end-of-term strategy there is no replacement subscription and no source cancellation step.
    // For the monthly after-mandate strategy, a null replacementSubscriptionId must never bypass cancellation —
    // it indicates an incomplete workflow that must be manually resolved, not silently finalized.
    const isEndOfTerm = q.snapshot?.collectionStrategy === "ONE_RAZORPAY_DIFFERENTIAL_ORDER_END_OF_TERM";
    if (!op.replacementSubscriptionId) {
      if (!isEndOfTerm) throw new SyntheticUpgradeError(409, "MONTHLY_OPERATION_MISSING_REPLACEMENT_SUBSCRIPTION");
      return this.finalize(actor, operationId, evidenceFingerprint);
    }
    const intent = await this.pool.query(`INSERT INTO billing_upgrade_synthetic_provider_steps
      (id,"organizationId","operationId",step,"idempotencyKey",status,request)
      VALUES ($1,$2,$3,'SOURCE_CANCELLATION',$4,'INTENT',$5::jsonb)
      ON CONFLICT ("operationId",step) DO NOTHING`,
    [randomUUID(), actor.organizationId, op.id, `${op.id}:source-cancel`, JSON.stringify({ sourceProviderSubscriptionId: q.sourceProviderSubscriptionId, cancelAtCycleEnd: true })]);
    if (intent.rowCount !== 1) {
      const existingStep = await this.pool.query<{ status: string }>(
        `SELECT status FROM billing_upgrade_synthetic_provider_steps WHERE "operationId"=$1 AND "organizationId"=$2 AND step='SOURCE_CANCELLATION'`,
        [op.id, actor.organizationId],
      );
      if (existingStep.rows[0]?.status === "CONFIRMED") {
        await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='SOURCE_CANCELLED',"updatedAt"=clock_timestamp()
          WHERE id=$1 AND "organizationId"=$2 AND status IN ('PAYMENT_CAPTURED','AUTHORIZED','CANCELLATION_PENDING')`, [op.id, actor.organizationId]);
        return this.finalize(actor, operationId, evidenceFingerprint);
      }
      if (existingStep.rows[0]?.status === "AMBIGUOUS" && q.sourceProviderSubscriptionId) {
        const retried = await this.provider.cancelOldSubscription({
          operationId: op.id,
          idempotencyKey: `${op.id}:source-cancel-reconcile`,
          oldSubscriptionId: q.sourceProviderSubscriptionId,
        }).catch(() => ({ cancelled: false }));
        if (retried.cancelled) {
          await this.pool.query(`UPDATE billing_upgrade_synthetic_provider_steps SET status='CONFIRMED',response=$3::jsonb,"confirmedAt"=clock_timestamp()
            WHERE "operationId"=$1 AND "organizationId"=$2 AND step='SOURCE_CANCELLATION' AND status='AMBIGUOUS'`,
          [op.id, actor.organizationId, JSON.stringify({ providerReadbackVerified: true, cancelledAtPeriodEnd: true, confirmed: true })]);
          await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='SOURCE_CANCELLED',"lastErrorCode"=NULL,"updatedAt"=clock_timestamp()
            WHERE id=$1 AND "organizationId"=$2 AND status IN ('PAYMENT_CAPTURED','AUTHORIZED','CANCELLATION_PENDING')`, [op.id, actor.organizationId]);
          return this.finalize(actor, operationId, evidenceFingerprint);
        }
      }
      await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='CANCELLATION_PENDING',"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND status IN ('PAYMENT_CAPTURED','AUTHORIZED','CANCELLATION_PENDING')`, [op.id, actor.organizationId]);
      return { ...(await this.operationView(actor, op.id)), recovery: "CANCELLATION_RECONCILIATION_REQUIRED" };
    }
    await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='CANCELLATION_PENDING',"updatedAt"=clock_timestamp()
      WHERE id=$1 AND "organizationId"=$2 AND status IN ('PAYMENT_CAPTURED','AUTHORIZED')`, [op.id, actor.organizationId]);
    if (this.externalTestGuard?.reserveCancellationAttempt) {
      try {
        await this.externalTestGuard.reserveCancellationAttempt({ organizationId: actor.organizationId, idempotencyKey: `${op.id}:cancel-source` });
      } catch (error) {
        await this.markStepAndOperation(op.id, actor.organizationId, "SOURCE_CANCELLATION",
          "CANCELLATION_NOT_DISPATCHED_EXPOSURE_GUARD", false, "RECONCILIATION_REQUIRED");
        return { ...(await this.operationView(actor, op.id)), recovery: "CANCELLATION_NOT_DISPATCHED" };
      }
    }
    try {
      const result = await this.provider.cancelOldSubscription({ operationId: op.id, idempotencyKey: `${op.id}:cancel-source`, oldSubscriptionId: q.sourceProviderSubscriptionId });
      if (!result.cancelled) throw new SyntheticUpgradeError(409, "SOURCE_CANCELLATION_NOT_CONFIRMED");
      await this.pool.query(`UPDATE billing_upgrade_synthetic_provider_steps SET status='CONFIRMED',response=$3::jsonb,"confirmedAt"=clock_timestamp()
        WHERE "operationId"=$1 AND "organizationId"=$2 AND step='SOURCE_CANCELLATION' AND status='INTENT'`,
      [op.id, actor.organizationId, JSON.stringify({ cancelledAtPeriodEnd: true, confirmed: true })]);
      await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status='SOURCE_CANCELLED',"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND status='CANCELLATION_PENDING'`, [op.id, actor.organizationId]);
      return this.finalize(actor, op.id, evidenceFingerprint);
    } catch (error) {
      await this.markStepAndOperation(op.id, actor.organizationId, "SOURCE_CANCELLATION",
        error instanceof RazorpayReplacementUpgradeError ? error.code : "SOURCE_CANCELLATION_AMBIGUOUS", true, "CANCELLATION_PENDING");
      return { ...(await this.operationView(actor, op.id)), recovery: "CANCELLATION_RECONCILIATION_REQUIRED" };
    }
  }

  private async finalize(actor: SyntheticUpgradeActor, operationId: string, evidenceFingerprint?: string) {
    const op = await this.loadOperation(actor, operationId);
    const q = await this.loadQuote(actor.organizationId, op.quoteId);
    if (op.status !== "SOURCE_CANCELLED" && !(!op.replacementSubscriptionId && (op.status === "PAYMENT_CAPTURED" || op.status === "ACCEPTED"))) {
      throw new SyntheticUpgradeError(409, "SOURCE_CANCELLATION_NOT_CONFIRMED");
    }
    const isEndOfTerm = q.snapshot?.collectionStrategy === "ONE_RAZORPAY_DIFFERENTIAL_ORDER_END_OF_TERM";
    if (op.replacementSubscriptionId && !isEndOfTerm) {
      // A successful cancellation response alone is insufficient: verify that
      // the original mandate cannot renew before switching the local binding.
      let source = await this.provider.reconcileSubscription(q.sourceProviderSubscriptionId);
      if (source.subscriptionId === q.sourceProviderSubscriptionId &&
          !(source.status === "cancelled" || source.status === "completed" || source.cancelAtCycleEnd === true) &&
          (source.status === "active" || source.status === "authenticated")) {
        // Real Razorpay omits cancel_at_cycle_end on GET readback; retry
        // cancellation once (now immediate) so stuck SOURCE_CANCELLED ops self-heal.
        const retried = await this.provider.cancelOldSubscription({
          operationId: op.id,
          idempotencyKey: `${op.id}:cancel-source:finalize`,
          oldSubscriptionId: q.sourceProviderSubscriptionId,
        });
        if (retried.cancelled) {
          source = await this.provider.reconcileSubscription(q.sourceProviderSubscriptionId);
        }
      }
      if (source.subscriptionId !== q.sourceProviderSubscriptionId ||
          !(source.status === "cancelled" || source.status === "completed" || source.cancelAtCycleEnd === true)) {
        throw new SyntheticUpgradeError(409, "SOURCE_CANCELLATION_NOT_CONFIRMED_BY_PROVIDER");
      }
      const step = await this.pool.query(`SELECT 1 FROM billing_upgrade_synthetic_provider_steps
        WHERE "operationId"=$1 AND "organizationId"=$2 AND step='SOURCE_CANCELLATION' AND status='CONFIRMED'
          AND request->>'sourceProviderSubscriptionId'=$3
          AND (response->>'providerReadbackVerified'='true' OR response->>'confirmed'='true')`,
      [op.id, actor.organizationId, q.sourceProviderSubscriptionId]);
      if (step.rowCount !== 1) throw new SyntheticUpgradeError(409, "SOURCE_CANCELLATION_STEP_RECONCILIATION_REQUIRED");
    }
    const payment = op.paymentId ? await this.pool.query<{ capturedAt: Date; providerPayload: Record<string, unknown> }>(
      `SELECT "providerCapturedAt" AS "capturedAt","providerPayload" FROM payment_transactions WHERE "organizationId"=$1 AND "subscriptionId"=$2 AND "razorpayPaymentId"=$3 AND status='SUCCEEDED'`,
      [actor.organizationId, op.subscriptionId, op.paymentId]) : null;
    if (op.paymentId && !payment?.rowCount) throw new SyntheticUpgradeError(409, "CAPTURED_PAYMENT_RECORD_MISSING");
    let replacementProviderSnapshot: Awaited<ReturnType<RazorpayReplacementUpgradeProvider["reconcileSubscription"]>> | null = null;
    if (op.replacementSubscriptionId && !isEndOfTerm) {
      replacementProviderSnapshot = await this.provider.reconcileSubscription(op.replacementSubscriptionId);
      if (replacementProviderSnapshot.subscriptionId !== op.replacementSubscriptionId ||
          replacementProviderSnapshot.planId !== q.destinationPlanId ||
          !["authenticated", "active"].includes(replacementProviderSnapshot.status)) {
        throw new SyntheticUpgradeError(409, "REPLACEMENT_PROVIDER_SNAPSHOT_NOT_AUTHORIZED");
      }
    }
    const fingerprint = evidenceFingerprint ?? createHash("sha256").update(JSON.stringify({ operationId, quoteFingerprint: q.quoteFingerprint,
      replacementSubscriptionId: op.replacementSubscriptionId, paymentId: op.paymentId, sourceCancellationConfirmed: true })).digest("hex");
    const result = await this.finalizer.finalizeRazorpayAdapterMockAtomically({ organizationId: actor.organizationId, executionClass: this.executionClass,
      subscriptionId: op.subscriptionId, operationId: op.id, reservationId: op.reservationId!,
      expectedSubscriptionVersion: q.sourceSubscriptionVersion, expectedSourcePlanPriceId: q.sourcePlanPriceId,
      destinationPlanPriceId: q.destinationPlanPriceId, replacementProviderSubscriptionId: op.replacementSubscriptionId!,
      replacementProviderSnapshot: replacementProviderSnapshot ? {
        status: replacementProviderSnapshot.status,
        startAt: replacementProviderSnapshot.startAt ?? null,
        chargeAt: replacementProviderSnapshot.chargeAt ?? null,
        endedAt: replacementProviderSnapshot.endedAt ?? null,
        paidCount: replacementProviderSnapshot.paidCount ?? null,
        totalCount: replacementProviderSnapshot.totalCount ?? null,
      } : null,
      chargePaymentId: op.paymentId, amountMinor: q.payableMinor, currency: "INR", evidenceFingerprint: fingerprint,
      periodStart: q.periodStart, periodEnd: q.periodEnd, remainingCycles: q.remainingCycles, fencingGeneration: Number(op.fencingGeneration) });
    await this.pool.query(
      `UPDATE billing_subscription_replacements SET status='CANCELED',"updatedAt"=now()
       WHERE "organizationId"=$1 AND kind='RENEWAL' AND status IN ('CREATING','AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED')`,
      [actor.organizationId],
    );
    await this.quotes.processInvoiceOutbox(10);
    return { ...(await this.operationView(actor, op.id)), invoiceId: result.invoiceId };
  }

  private async loadQuote(organizationId: string, quoteId: string) {
    const result = await this.pool.query<any>(`SELECT q.id,q."quoteFingerprint",q."sourcePlanPriceId",q."destinationPlanPriceId",q."sourcePaymentTransactionId",
        q."sourcePaymentProviderId",q."sourceCreditMinor",q."destinationPriceMinor",q."destinationRemainderMinor",q."payableMinor",q.currency,q."periodStart",q."periodEnd",
        q."remainingCycles",q.snapshot,q."expiresAt",s."razorpaySubscriptionId" AS "sourceProviderSubscriptionId",dp."razorpayPlanId" AS "destinationPlanId"
      FROM billing_upgrade_synthetic_quotes q JOIN organization_subscriptions s ON s.id=q."subscriptionId" AND s."organizationId"=q."organizationId"
      JOIN plan_prices dp ON dp.id=q."destinationPlanPriceId"
      WHERE q.id=$1 AND q."organizationId"=$2 AND q."executionClass"=$3`, [quoteId, organizationId, this.executionClass]);
    if (!result.rowCount) throw new SyntheticUpgradeError(404, "UPGRADE_QUOTE_NOT_FOUND");
    const row = result.rows[0];
    return { ...row, sourceSubscriptionVersion: Number(row.snapshot.sourceSubscriptionVersion), quoteFingerprint: row.quoteFingerprint };
  }

  async getLatestOperation(actor: SyntheticUpgradeActor) {
    this.requireEnabled();
    await this.quotes.assertDisposableDatabase();
    const rows = await this.pool.query<UpgradeOperation>(
      `SELECT o.id,o."organizationId",o."quoteId",o."subscriptionId",o."actorUserId",o.status,
       o."idempotencyKey",o."replacementSubscriptionId",o."orderId",o."paymentId",o."reservationId",o."invoiceId",o."fencingGeneration"::text
       FROM billing_upgrade_synthetic_operations o
       JOIN billing_upgrade_synthetic_quotes q ON q.id=o."quoteId" AND q."organizationId"=o."organizationId"
       WHERE o."organizationId"=$1 AND o."executionClass"=$2 AND o.status <> 'FAILED'
         AND q.snapshot->>'collectionStrategy'='ONE_RAZORPAY_SUBSCRIPTION_CHECKOUT_WITH_UPFRONT_DIFFERENTIAL'
       ORDER BY o."createdAt" DESC LIMIT 1`,
      [actor.organizationId, this.executionClass],
    );
    const op = rows.rows[0];
    if (!op) throw new SyntheticUpgradeError(404, "NO_UPGRADE_OPERATION_FOUND");
    return this.checkoutView(actor.organizationId, op);
  }

  /**
   * Attribute a late event for the source subscription after a completed
   * replacement upgrade. The caller has already authenticated the durable
   * webhook and fetched current provider state. This never mutates the
   * replacement subscription or its entitlement.
   */
  async handleHistoricalSubscriptionEvent(
    client: import("pg").PoolClient,
    event: { providerEventId: string; eventType: string; providerCreatedAt: Date | null },
    providerState: { subscriptionId: string; status: string; planId: string },
  ): Promise<boolean> {
    if (event.eventType !== "subscription.cancelled" || providerState.status !== "cancelled" ||
        !event.providerEventId || !event.providerCreatedAt || !Number.isFinite(event.providerCreatedAt.getTime())) return false;

    const match = await client.query<{
      organizationId: string; operationId: string; replacementSubscriptionId: string;
      sourcePlanId: string; replacementStatus: string; executionClass: string;
    }>(`SELECT o."organizationId",o.id AS "operationId",o."replacementSubscriptionId" AS "replacementSubscriptionId",
          source_price."razorpayPlanId" AS "sourcePlanId",replacement.status AS "replacementStatus",o."executionClass"
        FROM billing_upgrade_synthetic_operations o
        JOIN billing_upgrade_synthetic_provider_steps step ON step."operationId"=o.id
          AND step."organizationId"=o."organizationId" AND step.step='SOURCE_CANCELLATION'
          AND step.request->>'sourceProviderSubscriptionId'=$1
        JOIN billing_upgrade_synthetic_quotes q ON q.id=o."quoteId" AND q."organizationId"=o."organizationId"
        JOIN plan_prices source_price ON source_price.id=q."sourcePlanPriceId"
        JOIN organization_subscriptions replacement ON replacement."organizationId"=o."organizationId"
          AND replacement."razorpaySubscriptionId"=o."replacementSubscriptionId"
        WHERE o.status='COMPLETED' AND o."executionClass" IN ('RAZORPAY_ADAPTER_MOCK','RAZORPAY_TEST_MODE')
          AND o."replacementSubscriptionId" IS NOT NULL AND o."replacementSubscriptionId"<>$1
        FOR UPDATE OF o,step,replacement`, [providerState.subscriptionId]);
    const row = match.rows[0];
    if (!row || row.sourcePlanId !== providerState.planId || row.replacementStatus !== "ACTIVE") return false;

    await client.query(`UPDATE billing_upgrade_synthetic_provider_steps
      SET status='CONFIRMED',response=COALESCE(response,'{}'::jsonb) || $3::jsonb,"confirmedAt"=COALESCE("confirmedAt",clock_timestamp())
      WHERE "operationId"=$1 AND "organizationId"=$2 AND step='SOURCE_CANCELLATION' AND status IN ('AMBIGUOUS','CONFIRMED')`,
    [row.operationId,row.organizationId,JSON.stringify({ confirmedByProviderEventId:event.providerEventId, providerStatus:providerState.status, providerCreatedAt:event.providerCreatedAt.toISOString() })]);
    await client.query(`INSERT INTO billing_upgrade_audit_events
      (id,"organizationId","quoteId","eventType","idempotencyKey",details,"occurredAt")
      SELECT $1,$2,NULL::text,'HISTORICAL_SOURCE_CANCELLATION_ATTRIBUTED',$3,$4::jsonb,clock_timestamp()
      FROM billing_upgrade_synthetic_operations o WHERE o.id=$5 AND o."organizationId"=$2
      ON CONFLICT ("idempotencyKey") DO NOTHING`,
    [randomUUID(),row.organizationId,`historical-source-event:${event.providerEventId}`,
      JSON.stringify({ providerEventId:event.providerEventId, sourceSubscriptionId:providerState.subscriptionId,
        replacementSubscriptionId:row.replacementSubscriptionId, occurredAt:event.providerCreatedAt.toISOString() }),row.operationId]);
    return true;
  }

  async handleCoreWebhookOrderEvent(event: {
    providerEventId: string;
    eventType: string;
    rawBodySha256: string;
    payload: unknown;
  }): Promise<boolean> {
    this.requireEnabled();
    await this.quotes.assertDisposableDatabase();
    const root = (event.payload ?? {}) as Record<string, any>;
    const payload = (root.payload ?? {}) as Record<string, any>;
    const payment = payload.payment?.entity;
    const order = payload.order?.entity;
    const orderId = payment?.order_id ?? order?.id;
    if (typeof orderId !== "string" || !/^order_[A-Za-z0-9]+$/.test(orderId)) return false;
    const found = await this.pool.query<{ id: string; organizationId: string }>(
      `SELECT id,"organizationId" FROM billing_upgrade_synthetic_operations WHERE "orderId"=$1 AND "executionClass"=$2`,
      [orderId, this.executionClass],
    );
    const operation = found.rows[0];
    if (!operation) return false;
    // Never activate Business entitlements from payment.authorized or payment.failed
    if (event.eventType !== "payment.captured" && event.eventType !== "order.paid") return true;
    if (typeof payment?.id !== "string") return false;
    await this.pool.query(
      `INSERT INTO billing_upgrade_razorpay_mock_webhook_events
       (id,"organizationId","operationId","providerEventId",event,"payloadHash",payload,status)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,'PENDING')
       ON CONFLICT ("providerEventId") DO NOTHING`,
      [randomUUID(), operation.organizationId, operation.id, event.providerEventId, event.eventType, event.rawBodySha256, JSON.stringify(root)],
    );
    await this.processPendingWebhooks(10);
    return true;
  }

  private async loadOperation(actor: SyntheticUpgradeActor, operationId: string): Promise<UpgradeOperation> {
    const result = await this.pool.query<UpgradeOperation>(`SELECT id,"organizationId","quoteId","subscriptionId","actorUserId",status,"lastErrorCode",
      "idempotencyKey","replacementSubscriptionId","orderId","paymentId","reservationId","invoiceId","fencingGeneration"::text
      FROM billing_upgrade_synthetic_operations WHERE id=$1 AND "organizationId"=$2 AND "actorUserId"=$3 AND "executionClass"=$4`,
    [operationId, actor.organizationId, actor.userId, this.executionClass]);
    if (!result.rowCount) throw new SyntheticUpgradeError(404, "UPGRADE_OPERATION_NOT_FOUND");
    return result.rows[0]!;
  }

  private async operationView(actor: SyntheticUpgradeActor, operationId: string) {
    const op = await this.loadOperation(actor, operationId);
    const result = await this.pool.query(`SELECT o.id AS "operationId",o.status,o."lastErrorCode",o."replacementSubscriptionId",o."orderId",o."paymentId",o."invoiceId",
      (SELECT p.response->>'checkoutUrl' FROM billing_upgrade_synthetic_provider_steps p WHERE p."operationId"=o.id AND p.step='REPLACEMENT_CREATE' AND p.status='CONFIRMED') AS "authorizationUrl",
      q.snapshot,q."quoteFingerprint",i.status AS "invoiceStatus",
      (SELECT json_agg(json_build_object('step',p.step,'status',p.status,'response',p.response) ORDER BY p."createdAt")
        FROM billing_upgrade_synthetic_provider_steps p WHERE p."operationId"=o.id) AS steps,
      plan.code AS "currentPlanCode",price.interval::text AS "currentInterval",s."currentPeriodStart" AS "periodStart",s."currentPeriodEnd" AS "renewalAt"
      FROM billing_upgrade_synthetic_operations o JOIN billing_upgrade_synthetic_quotes q ON q.id=o."quoteId" AND q."organizationId"=o."organizationId"
      JOIN organization_subscriptions s ON s.id=o."subscriptionId" AND s."organizationId"=o."organizationId"
      JOIN plan_prices price ON price.id=s."planPriceId" JOIN plans plan ON plan.id=price."planId"
      LEFT JOIN billing_upgrade_synthetic_invoice_outbox i ON i."operationId"=o.id
      WHERE o.id=$1 AND o."organizationId"=$2 AND o."actorUserId"=$3`, [op.id, actor.organizationId, actor.userId]);
    return { ...result.rows[0], executionClass: this.executionClass, keyId: process.env.RAZORPAY_KEY_ID ?? null, operationId: op.id, replayed: true };
  }

  private async checkoutView(organizationId: string, op: UpgradeOperation) {
    const q = await this.loadQuote(organizationId, op.quoteId);
    if (!op.orderId) return this.operationView({ organizationId, userId: op.actorUserId }, op.id);
    if (this.externalTestGuard?.recordCheckoutAttempt) {
      await this.externalTestGuard.recordCheckoutAttempt({ organizationId, idempotencyKey: `${op.id}:checkout:${op.orderId}` });
    }
    return { ...(await this.operationView({ organizationId, userId: op.actorUserId }, op.id)), checkout: {
      key: process.env.RAZORPAY_KEY_ID, order_id: op.orderId, amount: q.payableMinor, currency: q.currency,
    } };
  }

  private async markStepAndOperation(operationId: string, organizationId: string, step: string, code: string, ambiguous: boolean, operationStatus = "RECONCILIATION_REQUIRED", preserveOperationStatus = false,
    outcome: "PRE_DISPATCH_FAILURE" | "CONFIRMED_REJECTION" | "AMBIGUOUS_OUTCOME" = ambiguous ? "AMBIGUOUS_OUTCOME" : "PRE_DISPATCH_FAILURE") {
    await this.pool.query(`UPDATE billing_upgrade_synthetic_provider_steps SET status=$4,"response"=$5::jsonb
      WHERE "operationId"=$1 AND "organizationId"=$2 AND step=$3 AND status='INTENT'`,
    [operationId, organizationId, step, ambiguous ? "AMBIGUOUS" : "FAILED", JSON.stringify({ outcome, errorCode: code })]);
    if (!preserveOperationStatus) await this.pool.query(`UPDATE billing_upgrade_synthetic_operations SET status=$3,"lastErrorCode"=$4,"updatedAt"=clock_timestamp()
      WHERE id=$1 AND "organizationId"=$2 AND "executionClass"=$5 AND status NOT IN ('COMPLETED','FAILED')`,
    [operationId, organizationId, operationStatus, code, this.executionClass]);
  }

  private async insertStep(client: import("pg").PoolClient, organizationId: string, operationId: string, step: string, idempotencyKey: string, status: string, request: unknown) {
    await client.query(`INSERT INTO billing_upgrade_synthetic_provider_steps
      (id,"organizationId","operationId",step,"idempotencyKey",status,request)
      VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`, [randomUUID(), organizationId, operationId, step, idempotencyKey, status, JSON.stringify(request)]);
  }

  private requireEnabled() {
    if (!this.enabled) throw new SyntheticUpgradeError(404,
      this.executionClass === "RAZORPAY_TEST_MODE" ? "RAZORPAY_TEST_MODE_UPGRADE_DISABLED" : "RAZORPAY_ADAPTER_MOCK_EXECUTION_DISABLED");
  }
}
