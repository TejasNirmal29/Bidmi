import { randomUUID } from "node:crypto";
import { pool } from "@/lib/prisma.mts";
import { BillingApprovalRequiredError, InvalidSubscriptionTransitionError } from "../domain/subscription-state.mts";
import { isLocalTestSandbox } from "../domain/test-sandbox-policy.mts";
import { normalizeRazorpayPaymentStatus } from "../providers/razorpay/status-mapping.mts";
import type { CheckoutVerificationRepository, CheckoutVerificationTarget } from "../services/checkout-verification.service.mts";
import { mergeProviderPaymentStatus, PostgresTransactionLifecycleStore } from "../services/razorpay-webhook-synchronizer.mts";
import { SubscriptionLifecycleService } from "../services/subscription-lifecycle.service.mts";
import { contextExecutionClass, inferSubscriptionPaymentPurpose, persistImmutableBillingPaymentContext } from "./billing-payment-context.repository.mts";

export class PostgresCheckoutVerificationRepository implements CheckoutVerificationRepository {
  async findTarget(organizationId: string, providerSubscriptionId: string): Promise<CheckoutVerificationTarget | null> {
    const result = await pool.query<CheckoutVerificationTarget>(`
      SELECT subscription.id,subscription."organizationId",organization."planId" AS "currentPlanId",subscription."razorpaySubscriptionId" AS "providerSubscriptionId",
        plan.code AS "planCode",price.interval,
        customer."razorpayCustomerId" AS "providerCustomerId",
        EXISTS (SELECT 1 FROM billing_provider_operations operation WHERE operation."organizationId"=subscription."organizationId"
          AND operation.product='BIDMI_CORE' AND operation."operationType"='SUBSCRIPTION_CREATE'
          AND operation.state='SUCCEEDED' AND operation."providerObjectId"=subscription."razorpaySubscriptionId") AS "providerCreationVerified",
        subscription.status,price."amountMinor",price."currency",price."razorpayPlanId"
      FROM organization_subscriptions subscription
      INNER JOIN plan_prices price ON price.id=subscription."planPriceId" AND price."isApproved"=true AND price."amountMinor" IS NOT NULL
      INNER JOIN plans plan ON plan.id=price."planId"
      INNER JOIN organizations organization ON organization.id=subscription."organizationId" AND organization.status='ACTIVE' AND organization."deletedAt" IS NULL
      INNER JOIN billing_customers customer ON customer.id=subscription."billingCustomerId" AND customer."organizationId"=subscription."organizationId"
      WHERE subscription."organizationId"=$1 AND subscription."razorpaySubscriptionId"=$2
      LIMIT 1
    `, [organizationId, providerSubscriptionId]);
    return result.rows[0] ?? null;
  }

  async applyVerified(input: Parameters<CheckoutVerificationRepository["applyVerified"]>[0]) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const rows = await client.query<{
        id: string; organizationId: string; status: CheckoutVerificationTarget["status"]; version: number;
        currentPeriodStart: Date | null; currentPeriodEnd: Date | null; cancelAtPeriodEnd: boolean;
        amountMinor: number; currency: string; razorpayPlanId: string;
      }>(`
        SELECT subscription.id,subscription."organizationId",subscription.status,subscription.version,
          subscription."currentPeriodStart",subscription."currentPeriodEnd",subscription."cancelAtPeriodEnd",
          price."amountMinor",price."currency",price."razorpayPlanId"
        FROM organization_subscriptions subscription
        INNER JOIN plan_prices price ON price.id=subscription."planPriceId" AND price."isApproved"=true
        WHERE subscription.id=$1 AND subscription."organizationId"=$2
          AND subscription."razorpaySubscriptionId"=$3
        FOR UPDATE OF subscription
      `, [input.target.id, input.target.organizationId, input.target.providerSubscriptionId]);
      const current = rows.rows[0];
      if (!current || !current.razorpayPlanId || input.providerSubscription.planId !== current.razorpayPlanId || current.amountMinor !== input.payment.amount || current.currency !== input.payment.currency) {
        throw new Error("Verified checkout no longer matches the tenant-owned approved price");
      }

      await client.query(`UPDATE organization_subscriptions SET
        "providerStatus"=$3,"providerPaidCount"=COALESCE($4,"providerPaidCount"),"providerTotalCount"=COALESCE($5,"providerTotalCount"),
        "providerChargeAt"=COALESCE($6,"providerChargeAt"),"providerStartAt"=COALESCE($7,"providerStartAt"),
        "providerEndedAt"=COALESCE($8,"providerEndedAt"),"providerSnapshotSubscriptionId"=$11,
        "currentPeriodStart"=CASE WHEN $9::timestamptz IS NOT NULL AND ("currentPeriodStart" IS NULL OR "currentPeriodStart"<=$9) THEN $9 ELSE "currentPeriodStart" END,
        "currentPeriodEnd"=CASE WHEN $10::timestamptz IS NOT NULL AND ("currentPeriodEnd" IS NULL OR "currentPeriodEnd"<=$10) THEN $10 ELSE "currentPeriodEnd" END,
        "providerSnapshotVerifiedAt"=now(),"updatedAt"=now()
        WHERE id=$1 AND "organizationId"=$2
          AND (COALESCE($4::integer,"providerPaidCount") IS NULL OR COALESCE($5::integer,"providerTotalCount") IS NULL
            OR COALESCE($4::integer,"providerPaidCount")<=COALESCE($5::integer,"providerTotalCount"))`,
      [input.target.id,input.target.organizationId,input.providerSubscription.status,input.providerSubscription.paidCount ?? null,input.providerSubscription.totalCount ?? null,
        input.providerSubscription.chargeAt ?? null,input.providerSubscription.startAt ?? null,input.providerSubscription.endedAt ?? null,
        input.providerSubscription.currentPeriodStart ?? null,input.providerSubscription.currentPeriodEnd ?? null,input.target.providerSubscriptionId]);

      const periodStart = input.providerSubscription.currentPeriodStart ?? null;
      const periodEnd = input.providerSubscription.currentPeriodEnd ?? null;
      const lifecycle = new SubscriptionLifecycleService(new PostgresTransactionLifecycleStore(client));
      let finalStatus = current.status;
      let replayed = false;
      if (current.status === "SCHEDULED_CANCELLATION" && current.cancelAtPeriodEnd && input.providerStatus === "ACTIVE") {
        // Scheduled period-end cancellation is authoritative locally while provider reports active.
        // Do not regress scheduled cancellation back to ACTIVE.
      } else if (current.status === "EXPIRED" && input.providerStatus === "ACTIVE" &&
        periodEnd && periodEnd.getTime() > Date.now()) {
        // Authoritative provider reconciliation recovering a premature EXPIRED state for an active finite period
        await client.query(`
          UPDATE organization_subscriptions SET status='ACTIVE',version=version+1,"updatedAt"=now()
          WHERE id=$1 AND "organizationId"=$2 AND status='EXPIRED'
        `, [input.target.id, input.target.organizationId]);
        await client.query(`
          INSERT INTO subscription_history (id,"subscriptionId","idempotencyKey","fromStatus","toStatus",source,reason,metadata,"occurredAt")
          VALUES ($1,$2,$3,'EXPIRED','ACTIVE','PROVIDER_RECONCILIATION','Authoritative provider reconciliation restored unexpired finite subscription',$4::jsonb,now())
          ON CONFLICT ("subscriptionId","idempotencyKey") DO NOTHING
        `, [randomUUID(), input.target.id, `checkout-recover:${input.payment.id}`, JSON.stringify({
          currentPeriodStart: periodStart?.toISOString(), currentPeriodEnd: periodEnd?.toISOString(),
        })]);
        finalStatus = "ACTIVE";
      } else {
        try {
          const transition = await lifecycle.transition({
            organizationId: input.target.organizationId,
            subscriptionId: input.target.id,
            targetStatus: input.providerStatus,
            expectedVersion: current.version,
            idempotencyKey: `checkout-verify:${input.payment.id}`,
            context: {
              source: "PROVIDER_RECONCILIATION",
              providerAuthorizationVerified: true,
              ...(input.evidenceSource === "RAZORPAY_API_RECONCILIATION" || isLocalTestSandbox() ? { testSandboxPaymentVerified: true } : {}),
              commercialPolicy: input.commercialPolicy,
            },
            reason: `Server-verified Razorpay checkout state ${input.providerStatus}`,
          });
          finalStatus = transition.status;
          replayed = transition.replayed;
        } catch (error) {
          // Keep verified payment evidence even when a policy gate or a terminal internal state
          // prevents lifecycle activation. The subscription remains at its persisted state.
          if (!(error instanceof BillingApprovalRequiredError || error instanceof InvalidSubscriptionTransitionError)) throw error;
        }
      }

      if (finalStatus === "ACTIVE" && periodStart && periodEnd && periodStart.getTime() < periodEnd.getTime() &&
        (!current.currentPeriodStart || periodStart.getTime() >= current.currentPeriodStart.getTime()) &&
        (!current.currentPeriodEnd || periodEnd.getTime() >= current.currentPeriodEnd.getTime()) &&
        (periodStart.getTime() !== current.currentPeriodStart?.getTime() || periodEnd.getTime() !== current.currentPeriodEnd?.getTime())) {
        const periodUpdate = await client.query(`
          UPDATE organization_subscriptions SET "currentPeriodStart"=$3,"currentPeriodEnd"=$4,version=version+1,"updatedAt"=now()
          WHERE id=$1 AND "organizationId"=$2 AND status='ACTIVE'
          RETURNING status
        `, [input.target.id, input.target.organizationId, periodStart, periodEnd]);
        if (periodUpdate.rowCount === 1) {
          await client.query(`
            INSERT INTO subscription_history (id,"subscriptionId","idempotencyKey","fromStatus","toStatus",source,reason,metadata,"occurredAt")
            VALUES ($1,$2,$3,'ACTIVE','ACTIVE','PROVIDER_RECONCILIATION','Verified checkout billing period recorded',$4::jsonb,now())
            ON CONFLICT ("subscriptionId","idempotencyKey") DO NOTHING
          `, [randomUUID(), input.target.id, `checkout-period:${input.payment.id}`, JSON.stringify({
            currentPeriodStart: periodStart.toISOString(), currentPeriodEnd: periodEnd.toISOString(),
          })]);
        }
      }

      const normalized = normalizeRazorpayPaymentStatus(input.payment.status);
      const effectiveCapturedAt = input.payment.capturedAt ?? (normalized === "captured" ? input.payment.createdAt ?? null : null);
      const priorResult = await client.query<{
        id: string; organizationId: string; subscriptionId: string; amountMinor: number; currency: string; status: string; providerCapturedAt: Date | null;
      }>(`
        SELECT id,"organizationId","subscriptionId","amountMinor",currency,status,"providerCapturedAt"
        FROM payment_transactions WHERE "razorpayPaymentId"=$1 FOR UPDATE
      `, [input.payment.id]);
      const prior = priorResult.rows[0];
      if (prior && (prior.organizationId !== input.target.organizationId || prior.subscriptionId !== input.target.id ||
        prior.amountMinor !== input.payment.amount || prior.currency !== input.payment.currency)) {
        throw new Error("Payment identifier is already attached to another billing record");
      }
      if (prior?.providerCapturedAt && effectiveCapturedAt && prior.providerCapturedAt.getTime() !== effectiveCapturedAt.getTime()) {
        throw new Error("Provider capture timestamp conflicts with previously persisted payment evidence");
      }
      const paymentStatus = mergeProviderPaymentStatus(prior?.status, normalized);
      const snapshot = JSON.stringify({
        id: input.payment.id,
        status: normalized,
        amount: input.payment.amount,
        currency: input.payment.currency,
        method: input.payment.method ?? null,
        created_at: input.payment.createdAt?.toISOString() ?? null,
        captured_at: effectiveCapturedAt?.toISOString() ?? null,
        amount_refunded: input.payment.amount_refunded ?? null,
        refund_status: input.payment.refund_status ?? null,
        subscription_id: input.payment.subscription_id,
        subscription_plan_id: input.providerSubscription.planId,
        subscription_current_start: input.providerSubscription.currentPeriodStart?.toISOString() ?? null,
        subscription_current_end: input.providerSubscription.currentPeriodEnd?.toISOString() ?? null,
        evidence_source: input.evidenceSource ?? "CHECKOUT_SIGNATURE",
        ...(input.invoice ? { invoice: {
          id: input.invoice.id, status: input.invoice.status, payment_id: input.invoice.paymentId,
          amount: input.invoice.amount, amount_paid: input.invoice.amountPaid, currency: input.invoice.currency,
          paid_at: input.invoice.paidAt?.toISOString() ?? null,
        } } : {}),
      });
      let paymentId = prior?.id;
      if (prior) {
        await client.query(`UPDATE payment_transactions SET status=$2::"BillingPaymentStatus","providerCreatedAt"=COALESCE("providerCreatedAt",$4),"providerCapturedAt"=COALESCE("providerCapturedAt",$5),"providerPayload"=$3::jsonb,"updatedAt"=now() WHERE id=$1`, [prior.id, paymentStatus, snapshot, input.payment.createdAt ?? null, effectiveCapturedAt]);
        replayed = true;
      } else {
        paymentId = randomUUID();
        const inserted = await client.query(`
          INSERT INTO payment_transactions (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8::"BillingPaymentStatus",$9,$10,$11::jsonb,now(),now())
          ON CONFLICT DO NOTHING RETURNING id
        `, [paymentId, input.target.organizationId, input.target.id, `razorpay:${input.payment.id}`, input.payment.id,
          input.payment.amount, input.payment.currency, paymentStatus, input.payment.createdAt ?? null, effectiveCapturedAt, snapshot]);
        if (inserted.rowCount !== 1) {
          const existing = await client.query<{ id: string; organizationId: string; subscriptionId: string; amountMinor: number; currency: string; providerCapturedAt: Date | null }>(`
            SELECT id,"organizationId","subscriptionId","amountMinor",currency,"providerCapturedAt" FROM payment_transactions WHERE "razorpayPaymentId"=$1 FOR UPDATE
          `, [input.payment.id]);
          const row = existing.rows[0];
          if (!row || row.organizationId !== input.target.organizationId || row.subscriptionId !== input.target.id ||
            row.amountMinor !== input.payment.amount || row.currency !== input.payment.currency) {
            throw new Error("Payment idempotency conflict");
          }
          if (row.providerCapturedAt && effectiveCapturedAt && row.providerCapturedAt.getTime() !== effectiveCapturedAt.getTime()) {
            throw new Error("Provider capture timestamp conflicts with previously persisted payment evidence");
          }
          paymentId = row.id;
          replayed = true;
          await client.query(`UPDATE payment_transactions SET "providerCreatedAt"=COALESCE("providerCreatedAt",$2),"providerCapturedAt"=COALESCE("providerCapturedAt",$3),"updatedAt"=now() WHERE id=$1`, [row.id, input.payment.createdAt ?? null, effectiveCapturedAt]);
        }
      }

      if (paymentId) {
        await client.query(`
          INSERT INTO billing_audit_logs (id,"organizationId","actorUserId",action,"entityType","entityId",details,"occurredAt")
            SELECT $1,$2,$3,$6,'PaymentTransaction',$4,$5::jsonb,now()
          WHERE NOT EXISTS (SELECT 1 FROM billing_audit_logs WHERE "organizationId"=$2 AND action=$6 AND "entityType"='PaymentTransaction' AND "entityId"=$4)
        `, [randomUUID(), input.target.organizationId, input.actorUserId, paymentId,
          JSON.stringify({ providerPaymentId: input.payment.id, providerInvoiceId: input.invoice?.id ?? null, evidenceSource: input.evidenceSource ?? "CHECKOUT_SIGNATURE", status: paymentStatus }),
          input.evidenceSource === "RAZORPAY_API_RECONCILIATION" ? "RAZORPAY_API_PAYMENT_RECONCILED" : "CORE_CHECKOUT_VERIFIED"]);
      }
      if (!paymentId) throw new Error("Verified payment transaction was not persisted");
      if (paymentStatus === "SUCCEEDED") {
        const providerSubscriptionId = input.payment.subscription_id ?? input.target.providerSubscriptionId;
        const capturedAt = input.payment.capturedAt ?? new Date();
        const purpose = await inferSubscriptionPaymentPurpose(client, {
          organizationId: input.target.organizationId, providerSubscriptionId, capturedAt, excludePaymentId: paymentId,
        });
        await persistImmutableBillingPaymentContext(client, {
          paymentId, organizationId: input.target.organizationId, purpose, executionClass: contextExecutionClass(),
          providerPaymentId: input.payment.id, providerSubscriptionId, providerPlanId: input.providerSubscription.planId,
          providerOrderId: input.payment.order_id, servicePeriodStart: input.providerSubscription.currentPeriodStart,
          servicePeriodEnd: input.providerSubscription.currentPeriodEnd, source: input.evidenceSource ?? "CHECKOUT_SIGNATURE",
        });
      }
      if (input.invoiceIssuanceEnabled && paymentStatus === "SUCCEEDED") {
        await client.query(`INSERT INTO billing_invoice_reconciliation_jobs
          (id,"organizationId","paymentId",application,status,"createdAt","updatedAt")
          VALUES ($1,$2,$3,'BIDMI_CORE','PENDING',now(),now()) ON CONFLICT ("paymentId") DO NOTHING`,
        [randomUUID(), input.target.organizationId, paymentId]);
      }
      await client.query("COMMIT");
      return { status: finalStatus, paymentStatus, replayed, paymentTransactionId: paymentId };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
