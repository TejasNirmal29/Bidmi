import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { commercialPolicyBlockers, financeTaxInvoicePolicyBlockers, PENDING_COMMERCIAL_POLICY, renewalEntitlementRecoveryBlockers, type CommercialPolicy } from "../domain/commercial-policy.mts";
import { SubscriptionLifecycleService } from "./subscription-lifecycle.service.mts";
import type { SubscriptionLifecycleStore } from "../ports/billing-ports.mts";
import {
  BillingWebhookQuarantineError,
  type BillingWebhookEventHandler,
  type DurableBillingWebhookEvent,
  type PreparedBillingWebhookDecision,
} from "./durable-webhook-processor.mts";
import type { RazorpayHttpProvider, RazorpayPayment, RazorpaySubscriptionInvoice } from "../providers/razorpay/razorpay-provider.mts";
import type { RazorpaySubscriptionSnapshot } from "../ports/billing-ports.mts";
import { mapRazorpaySubscriptionStatus, normalizeRazorpayPaymentStatus } from "../providers/razorpay/status-mapping.mts";
import { hasEffectiveBillingEntitlement } from "../domain/entitlement-access.mts";
import { z } from "zod";
import { canActivateLocalTestSandboxPayment } from "../domain/test-sandbox-policy.mts";
import { contextExecutionClass, inferSubscriptionPaymentPurpose, persistImmutableBillingPaymentContext } from "../repositories/billing-payment-context.repository.mts";

type JsonRecord = Record<string, unknown>;
function record(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : null;
}

function providerStatusPriority(status: string | null): number {
  const mapped = status ? mapRazorpaySubscriptionStatus(status) : null;
  if (mapped === "CANCELED" || mapped === "EXPIRED") return 3;
  if (mapped === "ACTIVE" || mapped === "SCHEDULED_CANCELLATION") return 2;
  if (mapped === "PAST_DUE") return 1;
  return 0;
}

export function mergeProviderPaymentStatus(current: string | undefined, incoming: string): "PENDING" | "SUCCEEDED" | "FAILED" | "REFUNDED" {
  if (current === "REFUNDED") return "REFUNDED";
  if (incoming === "refunded") return "REFUNDED";
  if (current === "SUCCEEDED" && incoming !== "refunded") return "SUCCEEDED";
  if (incoming === "captured") return "SUCCEEDED";
  if (incoming === "failed") return current === "SUCCEEDED" ? "SUCCEEDED" : "FAILED";
  return current === "FAILED" ? "FAILED" : "PENDING";
}

export class PostgresTransactionLifecycleStore implements SubscriptionLifecycleStore {
  constructor(private readonly client: PoolClient) {}

  async findTransitionReplay(organizationId: string, subscriptionId: string, idempotencyKey: string) {
    const rows = await this.client.query<{ status: any; version: number }>(`
      SELECT s.status,s.version FROM subscription_history h
      JOIN organization_subscriptions s ON s.id=h."subscriptionId"
      WHERE s."organizationId"=$1 AND s.id=$2 AND h."idempotencyKey"=$3 LIMIT 1
    `, [organizationId, subscriptionId, idempotencyKey]);
    return rows.rows[0] ?? null;
  }

  async findForOrganization(organizationId: string, subscriptionId: string) {
    const rows = await this.client.query<{ id: string; organizationId: string; status: any; version: number }>(`
      SELECT id,"organizationId",status,version FROM organization_subscriptions
      WHERE "organizationId"=$1 AND id=$2 LIMIT 1
    `, [organizationId, subscriptionId]);
    return rows.rows[0] ?? null;
  }

  async commitTransition(input: Parameters<SubscriptionLifecycleStore["commitTransition"]>[0]) {
    const update = await this.client.query<{ status: any; version: number }>(`
      UPDATE organization_subscriptions SET status=$5::"BillingSubscriptionStatus",version=version+1,"updatedAt"=now()
      WHERE "organizationId"=$1 AND id=$2 AND status=$3::"BillingSubscriptionStatus" AND version=$4
      RETURNING status,version
    `, [input.organizationId, input.subscriptionId, input.expectedStatus, input.expectedVersion, input.nextStatus]);
    const row = update.rows[0];
    if (!row) throw new Error("Subscription changed concurrently during webhook synchronization");
    await this.client.query(`
      INSERT INTO subscription_history (id,"subscriptionId","idempotencyKey","fromStatus","toStatus",source,reason,"occurredAt")
      VALUES ($1,$2,$3,$4::"BillingSubscriptionStatus",$5::"BillingSubscriptionStatus",$6,$7,now())
    `, [randomUUID(), input.subscriptionId, input.idempotencyKey, input.expectedStatus, input.nextStatus, input.source, input.reason ?? null]);
    return { status: row.status, version: row.version, replayed: false };
  }
}

export class RazorpayBillingWebhookSynchronizer implements BillingWebhookEventHandler {
  constructor(
    private readonly provider: Pick<RazorpayHttpProvider, "fetchSubscription" | "fetchPayment"> & Partial<Pick<RazorpayHttpProvider, "fetchInvoice" | "cancelSubscription">>,
    private readonly commercialPolicyForOrganization: (organizationId: string) => CommercialPolicy = () => PENDING_COMMERCIAL_POLICY,
    private readonly invoiceIssuanceEnabled = false,
    private readonly localTestSandbox = false,
    private readonly now: () => Date = () => new Date(),
    private readonly onDifferentialOrderEvent?: (event: DurableBillingWebhookEvent) => Promise<boolean>,
    private readonly onHistoricalSubscriptionEvent?: (
      client: PoolClient,
      event: DurableBillingWebhookEvent,
      providerState: { subscriptionId: string; status: string; planId: string },
    ) => Promise<boolean>,
    private readonly enforceReplacementSafety?: (input: {
      event: DurableBillingWebhookEvent;
      subscription: RazorpaySubscriptionSnapshot;
      payment?: RazorpayPayment;
    }) => Promise<void>,
  ) {}

  async prepare(event: DurableBillingWebhookEvent): Promise<PreparedBillingWebhookDecision> {
    const providerEventAt = event.providerCreatedAt;
    if (!providerEventAt || !Number.isFinite(providerEventAt.getTime())) {
      return { kind: "quarantine", diagnosticsCode: "INVALID_PROVIDER_EVENT_TIMESTAMP" };
    }
    const root = record(event.payload);
    const payload = record(root?.payload);
    const subscriptionEntity = record(record(payload?.subscription)?.entity);
    const paymentEntity = record(record(payload?.payment)?.entity);
    const subscriptionId = typeof subscriptionEntity?.id === "string"
      ? subscriptionEntity.id
      : typeof paymentEntity?.subscription_id === "string" ? paymentEntity.subscription_id : undefined;
    if (!subscriptionId || !/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) {
      if (this.onDifferentialOrderEvent && ["payment.captured", "order.paid", "payment.authorized", "payment.failed"].includes(event.eventType)) {
        const handled = await this.onDifferentialOrderEvent(event);
        if (handled) {
          return {
            kind: "apply",
            apply: async () => {},
          };
        }
      }
      return { kind: "quarantine", diagnosticsCode: "INVALID_PROVIDER_SUBSCRIPTION_ID" };
    }

    let subscription: RazorpaySubscriptionSnapshot;
    try { subscription = await this.provider.fetchSubscription(subscriptionId); }
    catch { throw new Error("PROVIDER_SUBSCRIPTION_FETCH_FAILED"); }
    if (subscription.subscriptionId !== subscriptionId) return { kind: "quarantine", diagnosticsCode: "PROVIDER_SUBSCRIPTION_ID_MISMATCH" };
    let payment: RazorpayPayment | undefined;
    let providerInvoice: RazorpaySubscriptionInvoice | undefined;
    if (paymentEntity && typeof paymentEntity.id === "string") {
      try { payment = await this.provider.fetchPayment(paymentEntity.id); }
      catch { throw new Error("PROVIDER_PAYMENT_FETCH_FAILED"); }
      if (payment.subscription_id && payment.subscription_id !== subscriptionId) {
        return { kind: "quarantine", diagnosticsCode: "PROVIDER_PAYMENT_SUBSCRIPTION_MISMATCH" };
      }
      if (!payment.createdAt || !Number.isFinite(payment.createdAt.getTime())) {
        return { kind: "quarantine", diagnosticsCode: "PROVIDER_PAYMENT_TIMESTAMP_MISSING" };
      }
      if (!Number.isSafeInteger(payment.amount) || payment.amount < 0 || !/^[A-Z]{3}$/.test(payment.currency)) {
        return { kind: "quarantine", diagnosticsCode: "INVALID_PROVIDER_PAYMENT_AMOUNT_OR_CURRENCY" };
      }
      if (payment.invoice_id && typeof this.provider.fetchInvoice === "function") {
        try {
          const fetched = await this.provider.fetchInvoice(payment.invoice_id);
          if (
            fetched.id === payment.invoice_id &&
            fetched.subscriptionId === subscriptionId &&
            (!fetched.paymentId || fetched.paymentId === payment.id) &&
            fetched.amount === payment.amount &&
            fetched.currency === payment.currency
          ) {
            providerInvoice = fetched;
          }
        } catch {
          // Provider invoice metadata is supplementary; never block authoritative payment persistence.
        }
      }
    } else if (event.eventType.startsWith("payment.")) {
      return { kind: "quarantine", diagnosticsCode: "MISSING_PROVIDER_PAYMENT_ID" };
    }

    let targetStatus = mapRazorpaySubscriptionStatus(subscription.status, subscription.currentPeriodEnd);
    // `completed` only describes the provider's finite-cycle lifecycle. Paid
    // access is restored below only when the transaction ledger proves the
    // current period was paid.
    if (!targetStatus) return { kind: "quarantine", diagnosticsCode: "UNKNOWN_PROVIDER_SUBSCRIPTION_STATE" };

    // Provider mutations must complete before the webhook is acknowledged.
    // If a retired mandate cannot be stopped, the durable inbox can retry this
    // event instead of committing a false success and losing the alert.
    await this.enforceReplacementSafety?.({ event, subscription, payment });

    return {
      kind: "apply",
      apply: async (client) => {
        // A period-end replacement is a distinct Razorpay subscription. Keep
        // the source subscription authoritative until the replacement's
        // provider event proves that its future start has arrived.
        const replacementRows = await client.query<{
          id: string; organizationId: string; sourceSubscriptionId: string; sourceProviderSubscriptionId: string;
          targetPlanPriceId: string; targetProviderPlanId: string; effectiveAt: Date; status: string;
          replacementProviderSubscriptionId: string | null;
        }>(`SELECT id,"organizationId","sourceSubscriptionId","sourceProviderSubscriptionId","targetPlanPriceId","targetProviderPlanId","effectiveAt",status,"replacementProviderSubscriptionId"
            FROM billing_subscription_replacements
            WHERE ("replacementProviderSubscriptionId"=$1 OR "sourceProviderSubscriptionId"=$1)
              AND status IN ('AUTHORIZED','APPLIED','CANCELED') FOR UPDATE`, [subscriptionId]);
        const replacement = replacementRows.rows.find((row) => row.replacementProviderSubscriptionId === subscriptionId);
        const sourceReplacement = replacementRows.rows.find((row) => row.sourceProviderSubscriptionId === subscriptionId);
        if (replacement?.status === "CANCELED") {
          // A provider event for a future renewal mandate canceled by the buyer
          // must never activate it or change the still-ending source plan.
          return;
        }
        if (!replacement && sourceReplacement && ["AUTHORIZED", "CANCELED"].includes(sourceReplacement.status) &&
            (targetStatus === "CANCELED" || targetStatus === "EXPIRED") && providerEventAt < sourceReplacement.effectiveAt) {
          // Razorpay may report the source mandate terminal immediately after
          // the old mandate is stopped to prevent a duplicate renewal debit.
          // Keep BidMI's paid access through the original period end; the
          // scheduled replacement will take over only after its first charge.
          await client.query(`UPDATE organization_subscriptions SET
              "providerStatus"=$3,"providerStatusEventAt"=GREATEST(COALESCE("providerStatusEventAt",$4),$4),
              "cancelAtPeriodEnd"=true,version=version+1,"updatedAt"=now()
            WHERE "id"=$1 AND "razorpaySubscriptionId"=$2 AND "status" IN ('ACTIVE','SCHEDULED_CANCELLATION','PAST_DUE')
              AND ("providerStatusEventAt" IS NULL OR "providerStatusEventAt"<=$4)`,
          [sourceReplacement.sourceSubscriptionId, subscriptionId, subscription.status, providerEventAt]);
          return;
        }
        if (!replacement && sourceReplacement?.status === "APPLIED") {
          // Late source cancellation/renewal events belong to the superseded
          // mandate; its verified payment alert and provider cleanup were
          // durably handled in prepare() before the inbox can mark this event.
          return;
        }
        if (replacement && replacement.status === "AUTHORIZED" && subscriptionId !== replacement.sourceProviderSubscriptionId) {
          if (subscription.planId !== replacement.targetProviderPlanId) {
            throw new BillingWebhookQuarantineError("REPLACEMENT_PLAN_DOES_NOT_MATCH_PENDING_CHANGE");
          }
          const startEpoch = subscription.startAt ? Math.floor(subscription.startAt.getTime() / 1000) : null;
          const effectiveEpoch = Math.floor(replacement.effectiveAt.getTime() / 1000);
          if (startEpoch !== effectiveEpoch) throw new BillingWebhookQuarantineError("REPLACEMENT_START_DOES_NOT_MATCH_RENEWAL");
          if (providerEventAt.getTime() >= replacement.effectiveAt.getTime() &&
              ["active", "completed"].includes(subscription.status.toLowerCase())) {
            const destinationPrice = await client.query<{ amountMinor: number | null; currency: string; isApproved: boolean }>(
              `SELECT "amountMinor",currency,"isApproved" FROM plan_prices WHERE id=$1 FOR KEY SHARE`, [replacement.targetPlanPriceId]);
            const confirmedFirstCharge = payment && normalizeRazorpayPaymentStatus(payment.status) === "captured" &&
              destinationPrice.rows[0]?.isApproved === true && destinationPrice.rows[0]?.amountMinor === payment.amount &&
              destinationPrice.rows[0]?.currency === payment.currency && payment.subscription_id === subscriptionId;
            if (!confirmedFirstCharge) return;
            const switched = await client.query(`UPDATE organization_subscriptions s SET
                "razorpaySubscriptionId"=$3,"planPriceId"=$4,"scheduledPlanPriceId"=NULL,"scheduledPlanEffectiveAt"=NULL,
                "cancelAtPeriodEnd"=false,status='ACTIVE',"providerStatus"=$5,"providerStatusEventAt"=$6,
                "currentPeriodStart"=COALESCE($7,s."currentPeriodStart"),"currentPeriodEnd"=COALESCE($8,s."currentPeriodEnd"),
                "providerPaidCount"=COALESCE($9,s."providerPaidCount"),"providerTotalCount"=COALESCE($10,s."providerTotalCount"),
                version=version+1,"updatedAt"=now()
              WHERE s.id=$1 AND s."organizationId"=$2 AND s."razorpaySubscriptionId"=$11 AND s.status IN ('ACTIVE','SCHEDULED_CANCELLATION','PAST_DUE','CANCELED','EXPIRED')
              RETURNING s.id`, [replacement.sourceSubscriptionId, replacement.organizationId, subscriptionId,
              replacement.targetPlanPriceId, subscription.status, providerEventAt, subscription.currentPeriodStart ?? null,
              subscription.currentPeriodEnd ?? null, subscription.paidCount ?? null, subscription.totalCount ?? null,
              replacement.sourceProviderSubscriptionId]);
            if (switched.rowCount !== 1) throw new BillingWebhookQuarantineError("SOURCE_SUBSCRIPTION_CHANGED_BEFORE_REPLACEMENT");
            await client.query(`UPDATE organizations SET "planId"=(SELECT "planId" FROM plan_prices WHERE id=$2),"updatedAt"=now() WHERE id=$1`,
              [replacement.organizationId, replacement.targetPlanPriceId]);
            await client.query(`UPDATE billing_subscription_replacements SET status='APPLIED',"updatedAt"=now() WHERE id=$1 AND status='AUTHORIZED'`, [replacement.id]);
            await client.query(`INSERT INTO subscription_history (id,"subscriptionId","idempotencyKey","fromStatus","toStatus",source,reason,metadata,"occurredAt")
              VALUES ($1,$2,$3,'ACTIVE','ACTIVE','PROVIDER_WEBHOOK','Authorized replacement subscription started at renewal',$4::jsonb,$5)
              ON CONFLICT ("subscriptionId","idempotencyKey") DO NOTHING`, [randomUUID(), replacement.sourceSubscriptionId,
              `replacement-applied:${replacement.id}`, JSON.stringify({ providerEventId: event.providerEventId, replacementSubscriptionId: subscriptionId,
                targetPlanPriceId: replacement.targetPlanPriceId, effectiveAt: replacement.effectiveAt.toISOString() }), providerEventAt]);
            await client.query(`INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
              VALUES ($1,$2,'BILLING_REPLACEMENT_PLAN_APPLIED','OrganizationSubscription',$3,$4::jsonb,$5)
              ON CONFLICT DO NOTHING`, [randomUUID(), replacement.organizationId, replacement.sourceSubscriptionId,
              JSON.stringify({ providerEventId: event.providerEventId, oldSubscriptionId: replacement.sourceProviderSubscriptionId,
                replacementSubscriptionId: subscriptionId, targetPlanPriceId: replacement.targetPlanPriceId }), providerEventAt]);
          } else {
            // The authorization event confirms a future mandate only. Do not
            // attach it as the live subscription or alter paid access early.
            return;
          }
        }
        let internalRows = await client.query<{
          id: string; organizationId: string; billingCustomerId: string; status: string; version: number; providerStatus: string | null;
          providerStatusEventAt: Date | null;
          currentPeriodStart: Date | null; currentPeriodEnd: Date | null; cancelAtPeriodEnd: boolean;
          scheduledPlanPriceId: string | null; scheduledPlanEffectiveAt: Date | null;
          interval: "MONTH" | "YEAR";
          amountMinor: number | null; currency: string; planPriceApproved: boolean; razorpayPlanId: string | null;
        }>(`
          SELECT s.id,s."organizationId",s."billingCustomerId",s.status,s.version,s."providerStatus",s."providerStatusEventAt",s."currentPeriodStart",s."currentPeriodEnd",s."cancelAtPeriodEnd",s."scheduledPlanPriceId",s."scheduledPlanEffectiveAt",
            pp."amountMinor",pp.currency,pp."isApproved" AS "planPriceApproved",pp."razorpayPlanId",pp.interval::text AS interval
          FROM organization_subscriptions s
          JOIN plan_prices pp ON pp.id=s."planPriceId"
          WHERE s."razorpaySubscriptionId"=$1 FOR UPDATE OF s
        `, [subscriptionId]);
        if (!internalRows.rows[0]) {
          // Recover the narrow case where Razorpay's create response was
          // verified and stored in the operation ledger but local attachment
          // failed. Correlation is tenant + operation idempotency key + exact
          // approved provider plan, never provider ID alone.
          const recovery = await client.query<{ id: string; organizationId: string; operationId: string }>(`
            SELECT s.id,s."organizationId",op.id AS "operationId"
            FROM billing_provider_operations op
            JOIN organization_subscriptions s ON s."organizationId"=op."organizationId" AND s."idempotencyKey"=op."idempotencyKey"
            JOIN plan_prices pp ON pp.id=s."planPriceId"
            WHERE op."providerObjectId"=$1 AND op.product='BIDMI_CORE' AND op."operationType"='SUBSCRIPTION_CREATE'
              AND op.state IN ('SUCCEEDED','RECONCILIATION_REQUIRED') AND pp."isApproved"=true AND pp."razorpayPlanId"=$2
              AND s."razorpaySubscriptionId" IS NULL AND s.status='PENDING_AUTHORIZATION'
            FOR UPDATE OF op,s
          `, [subscriptionId, subscription.planId]);
          if (recovery.rows.length === 1) {
            const recovered = recovery.rows[0]!;
            await client.query(`UPDATE organization_subscriptions SET "razorpaySubscriptionId"=$2,"updatedAt"=now()
              WHERE id=$1 AND "organizationId"=$3 AND "razorpaySubscriptionId" IS NULL`,
            [recovered.id, subscriptionId, recovered.organizationId]);
            await client.query(`INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
              VALUES ($1,$2,'CORE_PROVIDER_SUBSCRIPTION_RECOVERED','OrganizationSubscription',$3,$4::jsonb,now())
              ON CONFLICT DO NOTHING`,
            [randomUUID(), recovered.organizationId, recovered.id, JSON.stringify({ providerEventId: event.providerEventId, providerOperationId: recovered.operationId, providerPlanId: subscription.planId })]);
            await client.query(`UPDATE billing_provider_operations SET state='SUCCEEDED',"reconciliationStatus"='RECONCILED',
              "reconciliationNote"='PROVIDER_SUBSCRIPTION_RECOVERED_FROM_WEBHOOK',"updatedAt"=now()
              WHERE id=$1 AND state IN ('SUCCEEDED','RECONCILIATION_REQUIRED') AND "providerObjectId"=$2`, [recovered.operationId, subscriptionId]);
            internalRows = await client.query(`
               SELECT s.id,s."organizationId",s."billingCustomerId",s.status,s.version,s."providerStatus",s."providerStatusEventAt",s."currentPeriodStart",s."currentPeriodEnd",s."cancelAtPeriodEnd",s."scheduledPlanPriceId",s."scheduledPlanEffectiveAt",
                pp."amountMinor",pp.currency,pp."isApproved" AS "planPriceApproved",pp."razorpayPlanId",pp.interval::text AS interval
              FROM organization_subscriptions s JOIN plan_prices pp ON pp.id=s."planPriceId"
              WHERE s."razorpaySubscriptionId"=$1 FOR UPDATE OF s
            `, [subscriptionId]);
          }
        }
        let internal = internalRows.rows[0];
        if (!internal) {
          // A source subscription may have been replaced during an upgrade.
          // Attribute its late lifecycle event to the durable upgrade history
          // without applying it to the replacement subscription.
          const attributed = await this.onHistoricalSubscriptionEvent?.(client, event, {
            subscriptionId,
            status: subscription.status,
            planId: subscription.planId ?? "",
          });
          if (attributed) return;
          throw new BillingWebhookQuarantineError("INTERNAL_SUBSCRIPTION_NOT_FOUND");
        }
        if (subscription.planId !== internal.razorpayPlanId) {
          const scheduledTarget = internal.scheduledPlanPriceId && internal.scheduledPlanEffectiveAt && providerEventAt >= internal.scheduledPlanEffectiveAt
            ? await client.query<{ id: string; amountMinor: number | null; currency: string; isApproved: boolean; razorpayPlanId: string | null; interval: "MONTH" | "YEAR" }>(`
              SELECT id,"amountMinor",currency,"isApproved","razorpayPlanId",interval::text AS interval
              FROM plan_prices WHERE id=$1 AND "razorpayPlanId"=$2 AND "isApproved"=true FOR KEY SHARE
            `, [internal.scheduledPlanPriceId, subscription.planId])
            : null;
          const nextPrice = scheduledTarget?.rows[0];
          if (!nextPrice) throw new BillingWebhookQuarantineError("PROVIDER_PLAN_DOES_NOT_MATCH_BIDMI_PRICE");
          await client.query(`UPDATE organization_subscriptions SET "planPriceId"=$2,"scheduledPlanPriceId"=NULL,"scheduledPlanEffectiveAt"=NULL,version=version+1,"updatedAt"=now()
            WHERE id=$1 AND "scheduledPlanPriceId"=$2`, [internal.id, nextPrice.id]);
          await client.query(`INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
            VALUES ($1,$2,'BILLING_SCHEDULED_PLAN_APPLIED','OrganizationSubscription',$3,$4::jsonb,now()) ON CONFLICT DO NOTHING`,
          [randomUUID(), internal.organizationId, internal.id, JSON.stringify({ providerEventId: event.providerEventId, providerPlanId: subscription.planId, planPriceId: nextPrice.id })]);
          internal = { ...internal, version: internal.version + 1, scheduledPlanPriceId: null, scheduledPlanEffectiveAt: null,
            amountMinor: nextPrice.amountMinor, currency: nextPrice.currency, planPriceApproved: nextPrice.isApproved,
            razorpayPlanId: nextPrice.razorpayPlanId, interval: nextPrice.interval };
        }
        // Provider reads happen before this transaction. Fence status changes by
        // Razorpay's event time after taking the subscription row lock so a slow,
        // older worker cannot overwrite a newer lifecycle state.
        const staleProviderState = Boolean(internal.providerStatusEventAt && (
          providerEventAt.getTime() < internal.providerStatusEventAt.getTime() ||
          (providerEventAt.getTime() === internal.providerStatusEventAt.getTime() &&
            providerStatusPriority(subscription.status) < providerStatusPriority(internal.providerStatus))));

        if (subscription.providerCustomerId) {
          await this.mapAuthorizedProviderCustomer(client, internal, subscription.providerCustomerId);
        }

        const policy = this.commercialPolicyForOrganization(internal.organizationId);
        let persistedPaymentStatus: string | undefined;
        if (payment) {
          const requirePriceMatch = normalizeRazorpayPaymentStatus(payment.status) !== "unknown";
          if (requirePriceMatch && (!internal.planPriceApproved || internal.amountMinor == null ||
            payment.amount !== internal.amountMinor || payment.currency !== internal.currency)) {
            throw new BillingWebhookQuarantineError("PAYMENT_DOES_NOT_MATCH_APPROVED_PLAN_PRICE");
          }
          const persistedPayment = await this.persistPayment(client, internal, payment, subscription.planId!, providerInvoice,
            event.eventType, subscription);
          persistedPaymentStatus = persistedPayment.status;
          if (persistedPayment.status === "SUCCEEDED") {
            await client.query(`INSERT INTO billing_invoice_reconciliation_jobs
              (id,"organizationId","paymentId",application,status,"createdAt","updatedAt")
              VALUES ($1,$2,$3,'BIDMI_CORE','PENDING',now(),now()) ON CONFLICT ("paymentId") DO NOTHING`,
            [randomUUID(), internal.organizationId, persistedPayment.id]);
          }
          const paymentStatus = normalizeRazorpayPaymentStatus(payment.status);
          await client.query(`
            INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
            VALUES ($1,$2,$3,'PaymentTransaction',$4,$5::jsonb,now())
            ON CONFLICT DO NOTHING
          `, [randomUUID(), internal.organizationId,
            paymentStatus === "failed" ? "CORE_PAYMENT_FAILED" : paymentStatus === "captured" ? "CORE_PAYMENT_CAPTURED" : "CORE_PAYMENT_STATUS_OBSERVED",
            payment.id, JSON.stringify({ providerEventId: event.providerEventId, eventType: event.eventType, providerStatus: paymentStatus })]);
        }

        let nextTarget = staleProviderState ? internal.status as typeof targetStatus : targetStatus;
        const effectivePeriodEnd = subscription.currentPeriodEnd ?? internal.currentPeriodEnd;
        if (internal.status === "SCHEDULED_CANCELLATION" && nextTarget === "ACTIVE" &&
          internal.currentPeriodEnd && internal.currentPeriodEnd.getTime() > this.now().getTime()) {
          // Razorpay remains active until a period-end cancellation takes
          // effect. An ordinary active webhook must not erase its accepted
          // cancellation request before the paid period closes.
          nextTarget = "SCHEDULED_CANCELLATION";
        }
        if (internal.status === "SCHEDULED_CANCELLATION" && internal.cancelAtPeriodEnd &&
          nextTarget === "CANCELED" && effectivePeriodEnd && effectivePeriodEnd.getTime() > this.now().getTime() &&
          await this.hasVerifiedPaidAccess(client, internal.organizationId, internal.id, policy)) {
          // The cancellation was requested for period end. Razorpay can emit a
          // terminal state before the already-paid period closes; retain only
          // access backed by the recorded, verified payment and period.
          nextTarget = "SCHEDULED_CANCELLATION";
        }
        if (event.eventType === "subscription.completed" && internal.status === "ACTIVE" && nextTarget === "EXPIRED" &&
          effectivePeriodEnd && effectivePeriodEnd.getTime() > this.now().getTime()) {
          // Preserve only a period that was already activated locally and is
          // still backed by a verified captured payment. Provider completion
          // by itself cannot activate a pending subscription or extend access.
          const verifiedPaidPeriod = await this.hasVerifiedPaidAccess(client, internal.organizationId, internal.id, policy);
          if (verifiedPaidPeriod) nextTarget = "ACTIVE";
        }
        if (!staleProviderState && event.eventType === "payment.failed" &&
          ["ACTIVE", "PENDING_AUTHORIZATION"].includes(internal.status) && persistedPaymentStatus === "FAILED") {
          const currentPaidPeriod = internal.status === "ACTIVE" &&
            await this.hasVerifiedPaidAccess(client, internal.organizationId, internal.id, policy);
          if (!currentPaidPeriod) nextTarget = "PAST_DUE";
        }
        const normalizedPayment = payment ? normalizeRazorpayPaymentStatus(payment.status) : "unknown";
        const sandboxInitialPaymentVerified = canActivateLocalTestSandboxPayment({
          enabled: this.localTestSandbox,
          policy,
          currentStatus: internal.status,
          providerTargetStatus: nextTarget,
          persistedPaymentStatus,
          providerPaymentStatus: normalizedPayment,
        });
        const renewalRecovery = internal.status === "PAST_DUE" && persistedPaymentStatus === "SUCCEEDED" && nextTarget === "ACTIVE";
        const renewalRecoveryBlockers = renewalRecovery
          ? renewalEntitlementRecoveryBlockers(policy, this.invoiceIssuanceEnabled)
          : [];
        if (nextTarget === "ACTIVE" && internal.status !== "ACTIVE" && !renewalRecovery && !sandboxInitialPaymentVerified && commercialPolicyBlockers(policy).length > 0) {
          await client.query(`
            INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
            VALUES ($1,$2,'CORE_SUBSCRIPTION_STATE_POLICY_BLOCKED','OrganizationSubscription',$3,$4::jsonb,now())
          `, [randomUUID(), internal.organizationId, internal.id,
            JSON.stringify({ providerEventId: event.providerEventId, providerStatus: subscription.status, reason: "RECOVERY_PAYMENT_NOT_VERIFIED" })]);
          nextTarget = internal.status as typeof targetStatus;
        }
        if (renewalRecovery && renewalRecoveryBlockers.length > 0) {
          await client.query(`
            INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
            VALUES ($1,$2,'CORE_PAYMENT_RECOVERY_FINANCE_POLICY_PENDING','OrganizationSubscription',$3,$4::jsonb,now())
          `, [randomUUID(), internal.organizationId, internal.id,
            JSON.stringify({ providerEventId: event.providerEventId, paymentId: payment?.id ?? null, blockers: renewalRecoveryBlockers,
              providerPeriodStart: subscription.currentPeriodStart?.toISOString() ?? null,
              providerPeriodEnd: subscription.currentPeriodEnd?.toISOString() ?? null })]);
          nextTarget = internal.status as typeof targetStatus;
        }

        if (!staleProviderState && nextTarget === "CANCELED") {
          const activeUpgrade = await client.query(
            `SELECT 1 FROM billing_upgrade_synthetic_operations
             WHERE "organizationId"=$1 AND "subscriptionId"=$2
               AND status IN ('PAYMENT_CAPTURED','CANCELLATION_PENDING','SOURCE_CANCELLED','COMPLETED')
             LIMIT 1`,
            [internal.organizationId, internal.id],
          );
          if (activeUpgrade.rowCount && activeUpgrade.rowCount > 0) {
            nextTarget = internal.status as typeof targetStatus;
          }
        }
        let transitionResult: { status: string; version: number; replayed: boolean } | undefined;
        if (!staleProviderState) {
          const lifecycle = new SubscriptionLifecycleService(new PostgresTransactionLifecycleStore(client));
          try {
            transitionResult = await lifecycle.transition({
              organizationId: internal.organizationId,
              subscriptionId: internal.id,
              targetStatus: nextTarget,
              expectedVersion: internal.version,
              idempotencyKey: `razorpay-webhook:${event.providerEventId}`,
              context: {
                source: "PROVIDER_WEBHOOK",
                providerAuthorizationVerified: true,
                renewalPaymentVerified: renewalRecovery && renewalRecoveryBlockers.length === 0,
                testSandboxPaymentVerified: sandboxInitialPaymentVerified,
                commercialPolicy: policy,
              },
              reason: `Authoritative Razorpay state ${subscription.status}`,
            });
          } catch (error) {
            if (error instanceof Error && error.name === "BillingApprovalRequiredError") {
              throw new BillingWebhookQuarantineError("COMMERCIAL_APPROVAL_REQUIRED");
            }
            if (error instanceof Error && error.name === "InvalidSubscriptionTransitionError") {
              throw new BillingWebhookQuarantineError("INVALID_INTERNAL_STATE_TRANSITION");
            }
            throw error;
          }
          await client.query(`UPDATE organization_subscriptions SET "providerStatus"=$4,"providerStatusEventAt"=$2,"updatedAt"=now()
            WHERE id=$1 AND "organizationId"=$3 AND ("providerStatusEventAt" IS NULL OR "providerStatusEventAt"<=$2)`,
          [internal.id, providerEventAt, internal.organizationId, subscription.status]);
          const allowPaidPeriodSnapshot = Boolean(payment && normalizedPayment === "captured" &&
            !(renewalRecovery && renewalRecoveryBlockers.length > 0));
          await client.query(`UPDATE organization_subscriptions SET
              "providerPaidCount"=COALESCE($3,"providerPaidCount"),
              "providerTotalCount"=COALESCE($4,"providerTotalCount"),
              "providerChargeAt"=COALESCE($5,"providerChargeAt"),
              "providerStartAt"=COALESCE($6,"providerStartAt"),
              "providerEndedAt"=COALESCE($7,"providerEndedAt"),
              "providerSnapshotSubscriptionId"=$11,
              "currentPeriodStart"=CASE WHEN $8::timestamptz IS NOT NULL AND ("currentPeriodStart" IS NULL OR "currentPeriodStart"<=$8) THEN $8 ELSE "currentPeriodStart" END,
              "currentPeriodEnd"=CASE WHEN $9::timestamptz IS NOT NULL AND ("currentPeriodEnd" IS NULL OR "currentPeriodEnd"<=$9) THEN $9 ELSE "currentPeriodEnd" END,
              "providerSnapshotEventAt"=$2,"providerSnapshotVerifiedAt"=now(),"updatedAt"=now()
            WHERE id=$1 AND "organizationId"=$10 AND ("providerSnapshotEventAt" IS NULL OR "providerSnapshotEventAt"<=$2)
              AND (COALESCE($3::integer,"providerPaidCount") IS NULL OR COALESCE($4::integer,"providerTotalCount") IS NULL
                OR COALESCE($3::integer,"providerPaidCount")<=COALESCE($4::integer,"providerTotalCount"))`,
          [internal.id, providerEventAt, subscription.paidCount ?? null, subscription.totalCount ?? null,
            subscription.chargeAt ?? null, subscription.startAt ?? null, subscription.endedAt ?? null,
            allowPaidPeriodSnapshot ? subscription.currentPeriodStart ?? null : null,
            allowPaidPeriodSnapshot ? subscription.currentPeriodEnd ?? null : null, internal.organizationId, subscriptionId]);
        }
        if (payment && normalizedPayment === "captured" && subscription.currentPeriodStart && subscription.currentPeriodEnd &&
          !(renewalRecovery && renewalRecoveryBlockers.length > 0)) {
          await this.updatePeriodSnapshot(client, internal, event, subscription);
        }
        const paidAccessActive = await this.hasVerifiedPaidAccess(client, internal.organizationId, internal.id, policy);
        if (paidAccessActive) {
          await this.enqueueLifecycleEmail(client, internal.organizationId, internal.id,
            `billing-paid-activation:${internal.id}`, "SUBSCRIPTION_ACTIVATED");
        }
        if (transitionResult) {
          const template = this.emailTemplateFor(event.eventType, normalizedPayment, internal.status, nextTarget);
          const verifiedPaymentNotice = (template === "RENEWAL_SUCCEEDED" && persistedPaymentStatus === "SUCCEEDED" && renewalRecoveryBlockers.length === 0) ||
            (template === "PAYMENT_FAILED" && persistedPaymentStatus === "FAILED");
          if (template && template !== "SUBSCRIPTION_ACTIVATED" &&
            !(template === "RENEWAL_SUCCEEDED" && renewalRecoveryBlockers.length > 0) &&
            !(template === "PAYMENT_FAILED" && (staleProviderState || paidAccessActive)) &&
            (!transitionResult.replayed || verifiedPaymentNotice)) {
            const idempotencyKey = template === "RENEWAL_SUCCEEDED"
              ? `billing-renewal:${internal.id}:${subscription.currentPeriodStart?.toISOString() ?? providerEventAt.toISOString()}`
              : template === "PAYMENT_FAILED" && payment
                ? `billing-payment-failed:${payment.id}`
                : `billing-transition:razorpay-webhook:${event.providerEventId}:${template}`;
            await this.enqueueLifecycleEmail(client, internal.organizationId, internal.id, idempotencyKey, template);
          }
        }
      },
    };
  }

  private async hasVerifiedPaidAccess(client: PoolClient, organizationId: string, subscriptionId: string, policy: CommercialPolicy): Promise<boolean> {
    const rows = await client.query<{
      organizationStatus: "ACTIVE" | "TRIAL" | "SUSPENDED";
      status: "TRIALING" | "PENDING_AUTHORIZATION" | "ACTIVE" | "PAST_DUE" | "SCHEDULED_CANCELLATION" | "CANCELED" | "EXPIRED";
      providerSubscriptionId: string | null; currentPeriodStart: Date | null; currentPeriodEnd: Date | null;
      trialEndsAt: Date | null; createdAt: Date; planCode: string; interval: "MONTH" | "YEAR";
      amountMinor: number | null; currency: string; razorpayPlanId: string | null;
      approved: boolean; effectiveFrom: Date | null; effectiveUntil: Date | null;
    }>(`
      SELECT o.status AS "organizationStatus",s.status::text AS status,s."razorpaySubscriptionId" AS "providerSubscriptionId",
        s."currentPeriodStart",s."currentPeriodEnd",s."trialEndsAt",s."createdAt",p.code AS "planCode",
        pp.interval::text AS interval,pp."amountMinor",pp.currency,pp."razorpayPlanId",pp."isApproved" AS approved,
        pp."effectiveFrom",pp."effectiveUntil"
      FROM organization_subscriptions s
      JOIN organizations o ON o.id=s."organizationId"
      JOIN plan_prices pp ON pp.id=s."planPriceId"
      JOIN plans p ON p.id=pp."planId"
      WHERE s.id=$1 AND s."organizationId"=$2 AND o."deletedAt" IS NULL
    `, [subscriptionId, organizationId]);
    const row = rows.rows[0];
    if (!row) return false;
    const payments = await client.query<{ amountMinor: number; currency: string; providerCreatedAt: Date | null; providerPaymentId: string | null }>(`
      SELECT "amountMinor",currency,"providerCreatedAt","razorpayPaymentId" AS "providerPaymentId"
      FROM payment_transactions
      WHERE "organizationId"=$1 AND "subscriptionId"=$2 AND status='SUCCEEDED'
    `, [organizationId, subscriptionId]);
    return row.status !== "TRIALING" && hasEffectiveBillingEntitlement({
      enforced: true,
      organizationStatus: row.organizationStatus,
      subscription: {
        status: row.status,
        providerSubscriptionId: row.providerSubscriptionId,
        currentPeriodStart: row.currentPeriodStart,
        currentPeriodEnd: row.currentPeriodEnd,
        trialEndsAt: row.trialEndsAt,
        createdAt: row.createdAt,
        price: {
          planCode: row.planCode,
          interval: row.interval,
          amountMinor: row.amountMinor,
          currency: row.currency,
          razorpayPlanId: row.razorpayPlanId,
          approved: row.approved,
          effectiveFrom: row.effectiveFrom,
          effectiveUntil: row.effectiveUntil,
        },
        successfulPayments: payments.rows,
      },
    }, policy);
  }

  private emailTemplateFor(eventType: string, paymentStatus: string, from: string, to: string): string | null {
    if (eventType === "payment.failed" || eventType === "subscription.halted" || paymentStatus === "failed") return "PAYMENT_FAILED";
    if (paymentStatus === "captured" && (eventType === "subscription.charged" || from === "PAST_DUE")) return "RENEWAL_SUCCEEDED";
    if (to === "CANCELED") return "SUBSCRIPTION_CANCELED";
    if (to === "EXPIRED" || to === "COMPLETED") return "SUBSCRIPTION_EXPIRED";
    return null;
  }

  private async enqueueLifecycleEmail(client: PoolClient, organizationId: string, subscriptionId: string, idempotencyKey: string, template: string): Promise<void> {
    if (template === "PAYMENT_FAILED") {
      const admins = await client.query<{ id: string }>(`
        SELECT id FROM users
        WHERE "organizationId"=$1 AND role='BUYER' AND "buyerPermission"='PROCUREMENT_ADMIN' AND "isActive"=TRUE
        ORDER BY "createdAt" ASC,id ASC
      `, [organizationId]);
      for (const admin of admins.rows) {
        await client.query(`
          INSERT INTO notifications (id,"organizationId","userId",title,"bodyText","actionUrl","dedupeKey","createdAt")
          VALUES ($1,$2,$3,'Razorpay payment needs attention',
            'Razorpay reported a failed or halted subscription payment. Review Billing for the verified status and recovery options.',
            '/buyer/billing',$4,now())
          ON CONFLICT ("dedupeKey") DO NOTHING
        `, [randomUUID(), organizationId, admin.id, `${idempotencyKey}:notification:${admin.id}`]);
      }
    }

    const rows = await client.query<{ billingEmail: string | null; billingCustomerEmail: string | null; buyerEmail: string | null }>(`
      SELECT o."billingEmail" AS "billingEmail",bc."contactEmail" AS "billingCustomerEmail",
        (SELECT u.email FROM users u WHERE u."organizationId"=o.id AND u."isActive"=true AND u.role='BUYER'
          AND u."buyerPermission"='PROCUREMENT_ADMIN' ORDER BY u."createdAt",u.id LIMIT 1) AS "buyerEmail"
      FROM organizations o LEFT JOIN billing_customers bc ON bc."organizationId"=o.id
      WHERE o.id=$1 AND o."deletedAt" IS NULL
    `, [organizationId]);
    const candidates = [rows.rows[0]?.billingEmail, rows.rows[0]?.billingCustomerEmail, rows.rows[0]?.buyerEmail]
      .filter((candidate): candidate is string => typeof candidate === "string" && candidate.trim().length > 0)
      .map((candidate) => candidate.trim());
    const recipient = candidates.find((candidate) => z.string().max(254).email().safeParse(candidate).success)?.toLowerCase();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      await client.query(`
        INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
        VALUES ($1,$2,'BILLING_EMAIL_RECIPIENT_UNAVAILABLE','OrganizationSubscription',$3,$4::jsonb,now())
        ON CONFLICT DO NOTHING
      `, [randomUUID(), organizationId, subscriptionId, JSON.stringify({ eventId: idempotencyKey, template, reason: candidates.length ? "INVALID_RECIPIENT" : "NO_RECIPIENT" })]);
      return;
    }
    await client.query(`
      INSERT INTO email_outbox (id,"organizationId",recipient,template,payload,"idempotencyKey",status,attempts,"availableAt","createdAt","updatedAt")
      VALUES ($1,$2,$3,$4,$5::jsonb,$6,'PENDING',0,now(),now(),now())
      ON CONFLICT ("idempotencyKey") DO NOTHING
    `, [randomUUID(), organizationId, recipient, template, JSON.stringify({ subscriptionId }), idempotencyKey]);
  }

  private async mapAuthorizedProviderCustomer(
    client: PoolClient,
    subscription: { id: string; organizationId: string; billingCustomerId: string },
    providerCustomerId: string,
  ): Promise<void> {
    const localRows = await client.query<{ id: string; razorpayCustomerId: string | null }>(`
      SELECT id,"razorpayCustomerId" FROM billing_customers
      WHERE id=$1 AND "organizationId"=$2 FOR UPDATE
    `, [subscription.billingCustomerId, subscription.organizationId]);
    const local = localRows.rows[0];
    if (!local) throw new BillingWebhookQuarantineError("BILLING_CUSTOMER_TENANT_MISMATCH");
    if (local.razorpayCustomerId && local.razorpayCustomerId !== providerCustomerId) {
      throw new BillingWebhookQuarantineError("PROVIDER_CUSTOMER_MAPPING_CONFLICT");
    }
    const owner = await client.query<{ id: string }>(`
      SELECT id FROM billing_customers WHERE "razorpayCustomerId"=$1 AND id<>$2 LIMIT 1
    `, [providerCustomerId, subscription.billingCustomerId]);
    if (owner.rowCount) throw new BillingWebhookQuarantineError("PROVIDER_CUSTOMER_ALREADY_MAPPED");
    try {
      await client.query(`
        UPDATE billing_customers SET "razorpayCustomerId"=$3,"updatedAt"=now()
        WHERE id=$1 AND "organizationId"=$2 AND ("razorpayCustomerId" IS NULL OR "razorpayCustomerId"=$3)
      `, [subscription.billingCustomerId, subscription.organizationId, providerCustomerId]);
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
        throw new BillingWebhookQuarantineError("PROVIDER_CUSTOMER_ALREADY_MAPPED");
      }
      throw error;
    }
  }

  private async updatePeriodSnapshot(
    client: PoolClient,
    subscription: { id: string; organizationId: string; status: string; currentPeriodStart: Date | null; currentPeriodEnd: Date | null },
    event: DurableBillingWebhookEvent,
    provider: RazorpaySubscriptionSnapshot,
  ): Promise<void> {
    const start = provider.currentPeriodStart;
    const end = provider.currentPeriodEnd;
    if (!start || !end || start.getTime() >= end.getTime()) throw new BillingWebhookQuarantineError("INVALID_PROVIDER_BILLING_PERIOD");
    const oldStart = subscription.currentPeriodStart;
    const oldEnd = subscription.currentPeriodEnd;
    if ((oldStart && start.getTime() < oldStart.getTime()) || (oldEnd && end.getTime() < oldEnd.getTime())) {
      await client.query(`
        INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
        VALUES ($1,$2,'CORE_RENEWAL_PERIOD_STALE_IGNORED','OrganizationSubscription',$3,$4::jsonb,now())
      `, [randomUUID(), subscription.organizationId, subscription.id,
        JSON.stringify({ providerEventId: event.providerEventId, observedStart: start.toISOString(), observedEnd: end.toISOString() })]);
      return;
    }
    if (oldStart?.getTime() === start.getTime() && oldEnd?.getTime() === end.getTime()) return;
    const updated = await client.query<{ status: string }>(`
      UPDATE organization_subscriptions SET "currentPeriodStart"=$3,"currentPeriodEnd"=$4,
        version=version+1,"updatedAt"=now()
      WHERE id=$1 AND "organizationId"=$2
        AND ("currentPeriodStart" IS NULL OR "currentPeriodStart"<=$3)
        AND ("currentPeriodEnd" IS NULL OR "currentPeriodEnd"<=$4)
      RETURNING status
    `, [subscription.id, subscription.organizationId, start, end]);
    if (!updated.rowCount) {
      await client.query(`
        INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
        VALUES ($1,$2,'CORE_RENEWAL_PERIOD_CONFLICT','OrganizationSubscription',$3,$4::jsonb,now())
      `, [randomUUID(), subscription.organizationId, subscription.id, JSON.stringify({ providerEventId: event.providerEventId })]);
      return;
    }
    await client.query(`
      INSERT INTO subscription_history (id,"subscriptionId","idempotencyKey","fromStatus","toStatus",source,reason,metadata,"occurredAt")
      VALUES ($1,$2,$3,$4::"BillingSubscriptionStatus",$4::"BillingSubscriptionStatus",'PROVIDER_WEBHOOK','Verified provider billing period advanced',$5::jsonb,now())
      ON CONFLICT ("subscriptionId","idempotencyKey") DO NOTHING
    `, [randomUUID(), subscription.id, `renewal-period:${event.providerEventId}`, updated.rows[0]!.status,
      JSON.stringify({ providerEventId: event.providerEventId, currentPeriodStart: start.toISOString(), currentPeriodEnd: end.toISOString() })]);
    await client.query(`
      INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
      VALUES ($1,$2,'CORE_RENEWAL_PERIOD_ADVANCED','OrganizationSubscription',$3,$4::jsonb,now())
    `, [randomUUID(), subscription.organizationId, subscription.id,
      JSON.stringify({ providerEventId: event.providerEventId, currentPeriodStart: start.toISOString(), currentPeriodEnd: end.toISOString() })]);
  }

  private async persistPayment(client: PoolClient, subscription: { id: string; organizationId: string }, payment: RazorpayPayment, providerPlanId: string,
    providerInvoice?: RazorpaySubscriptionInvoice, eventType = "payment.captured", providerSubscription?: RazorpaySubscriptionSnapshot): Promise<{ id: string; status: string }> {
    const normalized = normalizeRazorpayPaymentStatus(payment.status);
    if (normalized === "unknown") throw new BillingWebhookQuarantineError("UNKNOWN_PROVIDER_PAYMENT_STATE");
    const priorRows = await client.query<{ id: string; organizationId: string; subscriptionId: string; amountMinor: number; currency: string; status: string; providerCapturedAt: Date | null }>(`
      SELECT id,"organizationId","subscriptionId","amountMinor",currency,status,"providerCapturedAt"
      FROM payment_transactions WHERE "razorpayPaymentId"=$1 FOR UPDATE
    `, [payment.id]);
    const prior = priorRows.rows[0];
    if (prior && (prior.organizationId !== subscription.organizationId || prior.subscriptionId !== subscription.id || prior.amountMinor !== payment.amount || prior.currency !== payment.currency)) {
      throw new BillingWebhookQuarantineError("PAYMENT_IDENTITY_OR_AMOUNT_MISMATCH");
    }
    if (prior?.providerCapturedAt && payment.capturedAt && prior.providerCapturedAt.getTime() !== payment.capturedAt.getTime()) {
      throw new BillingWebhookQuarantineError("PAYMENT_CAPTURE_TIMESTAMP_CONFLICT");
    }
    const status = mergeProviderPaymentStatus(prior?.status, normalized);
    const persistContext = async (paymentId: string, paymentStatus: string) => {
      if (paymentStatus !== "SUCCEEDED") return;
      const providerSubscriptionId = payment.subscription_id ?? providerSubscription?.subscriptionId;
      if (!providerSubscriptionId) throw new BillingWebhookQuarantineError("PAYMENT_CONTEXT_PROVIDER_SUBSCRIPTION_MISSING");
      const purpose = await inferSubscriptionPaymentPurpose(client, {
        organizationId: subscription.organizationId, providerSubscriptionId,
        capturedAt: payment.capturedAt ?? payment.createdAt ?? new Date(), excludePaymentId: paymentId,
      });
      await persistImmutableBillingPaymentContext(client, {
        paymentId, organizationId: subscription.organizationId, purpose, executionClass: contextExecutionClass(),
        providerPaymentId: payment.id, providerSubscriptionId, providerPlanId,
        providerOrderId: payment.order_id,
        servicePeriodStart: providerInvoice?.billingStart ?? providerSubscription?.currentPeriodStart,
        servicePeriodEnd: providerInvoice?.billingEnd ?? providerSubscription?.currentPeriodEnd,
        source: `WEBHOOK:${eventType}`,
      });
    };
    const safeSnapshot = JSON.stringify({
      id: payment.id,
      status: normalized,
      amount: payment.amount,
      currency: payment.currency,
      method: payment.method ?? null,
      created_at: payment.createdAt?.toISOString() ?? null,
      captured_at: payment.capturedAt?.toISOString() ?? null,
      amount_refunded: payment.amount_refunded ?? null,
      refund_status: payment.refund_status ?? null,
      dispute_status: null,
      subscription_id: payment.subscription_id ?? null,
      subscription_plan_id: providerPlanId,
      ...(providerInvoice ? {
        invoice_id: providerInvoice.id,
        invoice_status: providerInvoice.status,
        invoice_short_url: providerInvoice.shortUrl ?? null,
        invoice_number: providerInvoice.invoiceNumber ?? null,
        invoice_tax_amount: providerInvoice.taxAmount ?? null,
        invoice_document_type: (providerInvoice.taxAmount ?? 0) > 0 ? "PROVIDER_INVOICE" : "PROVIDER_PAYMENT_RECEIPT",
      } : payment.invoice_id ? { invoice_id: payment.invoice_id } : {}),
    });
    if (prior) {
      await client.query(`UPDATE payment_transactions SET status=$2::"BillingPaymentStatus","providerCreatedAt"=COALESCE("providerCreatedAt",$4),"providerCapturedAt"=COALESCE("providerCapturedAt",$5),"providerPayload"=COALESCE("providerPayload",'{}'::jsonb) || $3::jsonb,"updatedAt"=now() WHERE id=$1`, [prior.id, status, safeSnapshot, payment.createdAt, payment.capturedAt]);
      await persistContext(prior.id, status);
      return { id: prior.id, status };
    }
    const inserted = await client.query(`
      INSERT INTO payment_transactions (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8::"BillingPaymentStatus",$9,$10,$11::jsonb,now(),now())
      ON CONFLICT DO NOTHING RETURNING id
    `, [randomUUID(), subscription.organizationId, subscription.id, `razorpay:${payment.id}`, payment.id, payment.amount, payment.currency, status, payment.createdAt, payment.capturedAt, safeSnapshot]);
    if (inserted.rowCount === 1) {
      await persistContext(inserted.rows[0]!.id, status);
      return { id: inserted.rows[0]!.id, status };
    }
    const duplicate = await client.query<{ id: string; organizationId: string; subscriptionId: string; amountMinor: number; currency: string; status: string }>(`
      SELECT id,"organizationId","subscriptionId","amountMinor",currency,status FROM payment_transactions WHERE "razorpayPaymentId"=$1
    `, [payment.id]);
    const existing = duplicate.rows[0];
    if (!existing || existing.organizationId !== subscription.organizationId || existing.subscriptionId !== subscription.id || existing.amountMinor !== payment.amount || existing.currency !== payment.currency) {
      throw new BillingWebhookQuarantineError("PAYMENT_IDEMPOTENCY_CONFLICT");
    }
    const merged = mergeProviderPaymentStatus(existing.status, normalized);
    await client.query(`UPDATE payment_transactions SET status=$2::"BillingPaymentStatus","providerCreatedAt"=COALESCE("providerCreatedAt",$4),"providerCapturedAt"=COALESCE("providerCapturedAt",$5),"providerPayload"=COALESCE("providerPayload",'{}'::jsonb) || $3::jsonb,"updatedAt"=now() WHERE id=$1`, [existing.id, merged, safeSnapshot, payment.createdAt, payment.capturedAt]);
    await persistContext(existing.id, merged);
    return { id: existing.id, status: merged };
  }
}
