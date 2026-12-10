import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { PENDING_COMMERCIAL_POLICY } from "../domain/commercial-policy.mts";
import { SubscriptionLifecycleService } from "./subscription-lifecycle.service.mts";
import { PostgresTransactionLifecycleStore } from "./razorpay-webhook-synchronizer.mts";
import { mergeProviderPaymentStatus } from "./razorpay-webhook-synchronizer.mts";
import { mapRazorpaySubscriptionStatus, normalizeRazorpayPaymentStatus } from "../providers/razorpay/status-mapping.mts";
import type { RazorpayHttpProvider } from "../providers/razorpay/razorpay-provider.mts";
import type { RazorpaySubscriptionSnapshot } from "../ports/billing-ports.mts";
import { PostgresBillingProviderOperationStore, type BillingProduct, type BillingProviderOperation } from "../providers/razorpay/provider-operation-store.mts";

type ProviderMode = "RAZORPAY_TEST" | "RAZORPAY_LIVE";

export interface BillingReconciliationResult {
  runId: string;
  scannedCount: number;
  mismatchCount: number;
  failureCount: number;
}

export class BillingReconciliationService {
  private readonly operations: PostgresBillingProviderOperationStore;

  constructor(
    private readonly pool: Pool,
    private readonly provider: Pick<RazorpayHttpProvider, "fetchSubscription" | "fetchPayment" | "findCustomer">,
    private readonly providerMode: ProviderMode,
    private readonly productScope: BillingProduct | null = null,
  ) {
    this.operations = new PostgresBillingProviderOperationStore(pool);
  }

  /** Manual/bounded entry point. No cron or automatic provider requests are registered. */
  async runOnce(limit = 100): Promise<BillingReconciliationResult> {
    const runId = randomUUID();
    await this.pool.query(`INSERT INTO reconciliation_runs (id,status,"startedAt") VALUES ($1,'RUNNING',now())`, [runId]);
    let scannedCount = 0;
    let mismatchCount = 0;
    let failureCount = 0;
    try {
      const candidates = await this.operations.listReconciliationCandidates(Math.min(limit, 500), this.providerMode, this.productScope ?? undefined);
      for (const operation of candidates) {
        scannedCount += 1;
        const result = await this.reconcileOperation(operation, runId);
        if (result === "mismatch") mismatchCount += 1;
        if (result === "failure") failureCount += 1;
      }
      const paymentMismatches = await this.reconcilePendingPayments(limit);
      scannedCount += paymentMismatches.scanned;
      mismatchCount += paymentMismatches.mismatches;
      failureCount += paymentMismatches.failures;
      const status = failureCount > 0 || mismatchCount > 0 ? "PARTIAL" : "SUCCEEDED";
      await this.pool.query(`UPDATE reconciliation_runs SET status=$2::"BillingReconciliationStatus","scannedCount"=$3,"mismatchCount"=$4,"completedAt"=now(),"failureCode"=$5 WHERE id=$1`, [runId, status, scannedCount, mismatchCount, failureCount ? "PROVIDER_OR_DATABASE_FAILURE" : mismatchCount ? "RECONCILIATION_REQUIRED" : null]);
    } catch {
      failureCount += 1;
      await this.pool.query(`UPDATE reconciliation_runs SET status='FAILED',"scannedCount"=$2,"mismatchCount"=$3,"failureCode"='RECONCILIATION_RUN_FAILED',"completedAt"=now() WHERE id=$1`, [runId, scannedCount, mismatchCount]);
    }
    return { runId, scannedCount, mismatchCount, failureCount };
  }

  private async reconcileOperation(operation: BillingProviderOperation, runId: string): Promise<"resolved" | "mismatch" | "failure"> {
    if (operation.product !== "BIDMI_CORE") {
      await this.markOperatorRequired(operation.id, "PRODUCT_RECONCILER_NOT_CONFIGURED");
      return "mismatch";
    }
    if (operation.providerMode !== this.providerMode) {
      await this.markOperatorRequired(operation.id, "PROVIDER_MODE_MISMATCH");
      return "mismatch";
    }
      const providerObjectId = operation.providerObjectId ?? operation.targetProviderObjectId;
      if (!providerObjectId) {
      // No documented reliable lookup is available for an ambiguous create with no response ID.
      await this.markOperatorRequired(operation.id, "PROVIDER_OBJECT_ID_MISSING");
      return "mismatch";
    }
    try {
      if (operation.operationType === "CUSTOMER_CREATE") {
        const customer = await this.provider.findCustomer(providerObjectId);
        if (customer.id !== providerObjectId) throw new Error("provider object id mismatch");
        return await this.reconcileCustomer(operation, customer.id, runId);
      }
      const snapshot = await this.provider.fetchSubscription(providerObjectId);
      if (snapshot.subscriptionId !== providerObjectId) throw new Error("provider object id mismatch");
      return await this.reconcileSubscription(operation, snapshot, runId);
    } catch {
      await this.markOperationResult(operation.id, "FAILED", "PROVIDER_LOOKUP_FAILED");
      return "failure";
    }
  }

  private async reconcileCustomer(operation: BillingProviderOperation, customerId: string, runId: string): Promise<"resolved" | "mismatch"> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const customer = await client.query(`SELECT id FROM billing_customers WHERE "organizationId"=$1 AND ("razorpayCustomerId"=$2 OR "razorpayCustomerId" IS NULL) FOR UPDATE`, [operation.organizationId, customerId]);
      if (!customer.rowCount) {
        await this.updateOperationTx(client, operation.id, "OPERATOR_REQUIRED", "BILLING_CUSTOMER_NOT_MAPPED", null);
        await client.query("UPDATE reconciliation_runs SET " + '"scannedCount"="scannedCount"+1,"mismatchCount"="mismatchCount"+1' + " WHERE id=$1", [runId]);
        await client.query("COMMIT");
        return "mismatch";
      }
      await client.query(`UPDATE billing_customers SET "razorpayCustomerId"=$2,"updatedAt"=now() WHERE "organizationId"=$1 AND ("razorpayCustomerId" IS NULL OR "razorpayCustomerId"=$2)`, [operation.organizationId, customerId]);
      await this.updateOperationTx(client, operation.id, "RECONCILED", "CUSTOMER_CONFIRMED", customerId);
      await client.query(`UPDATE reconciliation_runs SET "scannedCount"="scannedCount"+1 WHERE id=$1`, [runId]);
      await client.query("COMMIT");
      return "resolved";
    } catch {
      await client.query("ROLLBACK");
      await this.markOperationResult(operation.id, "FAILED", "CUSTOMER_RECONCILIATION_FAILED");
      return "mismatch";
    } finally { client.release(); }
  }

  private async reconcileSubscription(operation: BillingProviderOperation, snapshot: RazorpaySubscriptionSnapshot, runId: string): Promise<"resolved" | "mismatch"> {
    const providerObjectId = operation.providerObjectId ?? operation.targetProviderObjectId;
    const providerStatus = snapshot.status;
    const cancellationConfirmed = operation.operationType === "SUBSCRIPTION_CANCEL" && providerStatus.toLowerCase() === "cancelled";
    // An active GET cannot prove a period-end cancellation: Razorpay exposes
    // scheduled plan updates here, but not the accepted cancel request.
    const scheduledCancellationConfirmed = false;
    const targetStatus = operation.operationType === "SUBSCRIPTION_CANCEL"
      ? cancellationConfirmed ? "CANCELED" : scheduledCancellationConfirmed ? "SCHEDULED_CANCELLATION" : null
      : mapRazorpaySubscriptionStatus(providerStatus, snapshot.currentPeriodEnd);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const locked = await client.query(`SELECT id FROM billing_provider_operations WHERE id=$1 AND state IN ('AMBIGUOUS','RECONCILIATION_REQUIRED') FOR UPDATE`, [operation.id]);
      if (!locked.rowCount) {
        await client.query("ROLLBACK");
        return "resolved";
      }
      const currentRows = await client.query<{ id: string; organizationId: string; status: any; version: number; razorpaySubscriptionId: string | null; razorpayPlanId: string | null }>(`
        SELECT s.id,s."organizationId",s.status,s.version,s."razorpaySubscriptionId",pp."razorpayPlanId"
        FROM organization_subscriptions s JOIN plan_prices pp ON pp.id=s."planPriceId"
        WHERE s."organizationId"=$1 AND (s."razorpaySubscriptionId"=$2 OR s."idempotencyKey"=$3) FOR UPDATE OF s
      `, [operation.organizationId, providerObjectId, operation.idempotencyKey]);
      const internal = currentRows.rows[0];
      if (!internal || !targetStatus) {
        await this.updateOperationTx(client, operation.id, "OPERATOR_REQUIRED", !internal ? "INTERNAL_SUBSCRIPTION_NOT_FOUND" : !targetStatus && operation.operationType === "SUBSCRIPTION_CANCEL" ? "PERIOD_END_CANCEL_REQUIRES_POST_EVIDENCE" : "UNKNOWN_PROVIDER_STATE", providerObjectId);
        await client.query(`UPDATE reconciliation_runs SET "scannedCount"="scannedCount"+1,"mismatchCount"="mismatchCount"+1 WHERE id=$1`, [runId]);
        await client.query("COMMIT");
        return "mismatch";
      }
      if (internal.razorpaySubscriptionId !== providerObjectId) {
        if (operation.operationType !== "SUBSCRIPTION_CREATE" || internal.razorpaySubscriptionId !== null ||
          internal.status !== "PENDING_AUTHORIZATION" || internal.razorpayPlanId !== snapshot.planId) {
          await this.updateOperationTx(client, operation.id, "OPERATOR_REQUIRED", "LOCAL_SUBSCRIPTION_CORRELATION_MISMATCH", providerObjectId);
          await client.query(`UPDATE reconciliation_runs SET "scannedCount"="scannedCount"+1,"mismatchCount"="mismatchCount"+1 WHERE id=$1`, [runId]);
          await client.query("COMMIT");
          return "mismatch";
        }
        await client.query(`UPDATE organization_subscriptions SET "razorpaySubscriptionId"=$2,"updatedAt"=now()
          WHERE id=$1 AND "organizationId"=$3 AND "idempotencyKey"=$4 AND "razorpaySubscriptionId" IS NULL`,
        [internal.id, providerObjectId, internal.organizationId, operation.idempotencyKey]);
        await client.query(`INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
          VALUES ($1,$2,'CORE_PROVIDER_SUBSCRIPTION_RECOVERED','OrganizationSubscription',$3,$4::jsonb,now()) ON CONFLICT DO NOTHING`,
        [randomUUID(), internal.organizationId, internal.id, JSON.stringify({ providerOperationId: operation.id, providerPlanId: snapshot.planId, source: "PLATFORM_RECONCILIATION" })]);
      }
      const lifecycle = new SubscriptionLifecycleService(new PostgresTransactionLifecycleStore(client));
      try {
        await lifecycle.transition({
          organizationId: internal.organizationId,
          subscriptionId: internal.id,
          targetStatus,
          expectedVersion: internal.version,
          idempotencyKey: `reconcile:${runId}:${operation.id}`,
          context: { source: "PROVIDER_RECONCILIATION", providerAuthorizationVerified: true, commercialPolicy: PENDING_COMMERCIAL_POLICY },
          reason: `Manual provider reconciliation confirmed ${providerStatus}`,
        });
      } catch (error) {
        if (error instanceof Error && (error.name === "BillingApprovalRequiredError" || error.name === "InvalidSubscriptionTransitionError")) {
          await this.updateOperationTx(client, operation.id, "OPERATOR_REQUIRED", error.name === "BillingApprovalRequiredError" ? "COMMERCIAL_APPROVAL_REQUIRED" : "INVALID_INTERNAL_STATE_TRANSITION", operation.providerObjectId);
          await client.query(`UPDATE reconciliation_runs SET "scannedCount"="scannedCount"+1,"mismatchCount"="mismatchCount"+1 WHERE id=$1`, [runId]);
          await client.query("COMMIT");
          return "mismatch";
        }
        throw error;
      }
      await client.query(`UPDATE organization_subscriptions SET
        "providerStatus"=$3,
        "providerPaidCount"=COALESCE($4,"providerPaidCount"),"providerTotalCount"=COALESCE($5,"providerTotalCount"),
        "providerChargeAt"=COALESCE($6,"providerChargeAt"),"providerStartAt"=COALESCE($7,"providerStartAt"),
        "providerEndedAt"=COALESCE($8,"providerEndedAt"),"providerSnapshotSubscriptionId"=$11,
        "currentPeriodStart"=CASE WHEN $9::timestamptz IS NOT NULL AND ("currentPeriodStart" IS NULL OR "currentPeriodStart"<=$9) THEN $9 ELSE "currentPeriodStart" END,
        "currentPeriodEnd"=CASE WHEN $10::timestamptz IS NOT NULL AND ("currentPeriodEnd" IS NULL OR "currentPeriodEnd"<=$10) THEN $10 ELSE "currentPeriodEnd" END,
        "providerSnapshotVerifiedAt"=now(),"updatedAt"=now()
        WHERE id=$1 AND "organizationId"=$2
          AND (COALESCE($4::integer,"providerPaidCount") IS NULL OR COALESCE($5::integer,"providerTotalCount") IS NULL
            OR COALESCE($4::integer,"providerPaidCount")<=COALESCE($5::integer,"providerTotalCount"))`,
      [internal.id,internal.organizationId,providerStatus,snapshot.paidCount ?? null,snapshot.totalCount ?? null,
        snapshot.chargeAt ?? null,snapshot.startAt ?? null,snapshot.endedAt ?? null,
        snapshot.currentPeriodStart ?? null,snapshot.currentPeriodEnd ?? null,providerObjectId]);
      if (operation.operationType === "SUBSCRIPTION_CANCEL") {
        await client.query(`UPDATE organization_subscriptions SET "cancelAtPeriodEnd"=$2,"updatedAt"=now() WHERE id=$1 AND "organizationId"=$3`, [internal.id, targetStatus === "SCHEDULED_CANCELLATION", internal.organizationId]);
        await client.query(`
          INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
          VALUES ($1,$2,'CORE_CANCELLATION_RECONCILED','OrganizationSubscription',$3,$4::jsonb,now())
        `, [randomUUID(), internal.organizationId, internal.id, JSON.stringify({ providerOperationId: operation.id, providerStatus, confirmedStatus: targetStatus })]);
      }
      await this.updateOperationTx(client, operation.id, "RECONCILED", "PROVIDER_STATE_CONFIRMED", operation.operationType === "SUBSCRIPTION_CANCEL" ? null : providerObjectId);
      await client.query(`UPDATE reconciliation_runs SET "scannedCount"="scannedCount"+1 WHERE id=$1`, [runId]);
      await client.query("COMMIT");
      return "resolved";
    } catch {
      await client.query("ROLLBACK");
      await this.markOperationResult(operation.id, "FAILED", "SUBSCRIPTION_RECONCILIATION_FAILED");
      return "mismatch";
    } finally { client.release(); }
  }

  private async reconcilePendingPayments(limit: number): Promise<{ scanned: number; mismatches: number; failures: number }> {
    const rows = await this.pool.query<{ id: string; organizationId: string; subscriptionId: string; razorpayPaymentId: string; amountMinor: number; currency: string; razorpaySubscriptionId: string | null }>(`
      SELECT p.id,p."organizationId",p."subscriptionId",p."razorpayPaymentId",p."amountMinor",p.currency,s."razorpaySubscriptionId"
      FROM payment_transactions p JOIN organization_subscriptions s ON s.id=p."subscriptionId" AND s."organizationId"=p."organizationId"
      JOIN billing_provider_operations subscription_operation ON subscription_operation."organizationId"=s."organizationId"
        AND subscription_operation.product='BIDMI_CORE' AND subscription_operation."operationType"='SUBSCRIPTION_CREATE'
        AND subscription_operation."idempotencyKey"=s."idempotencyKey" AND subscription_operation."providerMode"=$2::"BillingProviderMode"
      WHERE p.status='PENDING' AND p."razorpayPaymentId" IS NOT NULL
      ORDER BY p."updatedAt" ASC LIMIT $1
    `, [Math.min(limit, 500), this.providerMode]);
    let mismatches = 0;
    let failures = 0;
    for (const row of rows.rows) {
      try {
        const payment = await this.provider.fetchPayment(row.razorpayPaymentId);
        const status = normalizeRazorpayPaymentStatus(payment.status);
        if (payment.id !== row.razorpayPaymentId || status === "unknown" || payment.amount !== row.amountMinor || payment.currency !== row.currency || (payment.subscription_id && payment.subscription_id !== row.razorpaySubscriptionId)) {
          mismatches += 1;
          continue;
        }
        const mapped = mergeProviderPaymentStatus("PENDING", status);
        if (mapped === "SUCCEEDED" && (!payment.createdAt || !Number.isFinite(payment.createdAt.getTime()))) {
          mismatches += 1;
          continue;
        }
        await this.pool.query(`UPDATE payment_transactions SET status=$2::"BillingPaymentStatus","providerCreatedAt"=COALESCE("providerCreatedAt",$4),"providerPayload"=$3::jsonb,"updatedAt"=now() WHERE id=$1 AND status='PENDING'`,
          [row.id, mapped, JSON.stringify({ id: payment.id, status, amount: payment.amount, currency: payment.currency, created_at: payment.createdAt?.toISOString() ?? null, subscription_id: payment.subscription_id ?? null }), payment.createdAt ?? null]);
      } catch {
        failures += 1;
      }
    }
    return { scanned: rows.rowCount ?? 0, mismatches, failures };
  }

  private async markOperatorRequired(id: string, note: string): Promise<void> {
    await this.markOperationResult(id, "OPERATOR_REQUIRED", note);
  }

  private async markOperationResult(id: string, status: "RECONCILED" | "OPERATOR_REQUIRED" | "FAILED", note: string): Promise<void> {
    const state = status === "RECONCILED" ? "SUCCEEDED" : status === "OPERATOR_REQUIRED" ? "RECONCILIATION_REQUIRED" : "AMBIGUOUS";
    await this.pool.query(`UPDATE billing_provider_operations SET state=$2::"BillingProviderOperationState", "reconciliationStatus"=$3,"reconciliationNote"=$4,"updatedAt"=now() WHERE id=$1 AND state IN ('AMBIGUOUS','RECONCILIATION_REQUIRED')`, [id, state, status, note]);
  }

  private async updateOperationTx(client: PoolClient, id: string, status: "RECONCILED" | "OPERATOR_REQUIRED", note: string, providerObjectId: string | null): Promise<void> {
    const state = status === "RECONCILED" ? "SUCCEEDED" : "RECONCILIATION_REQUIRED";
    await client.query(`UPDATE billing_provider_operations SET state=$2::"BillingProviderOperationState","reconciliationStatus"=$3,"reconciliationNote"=$4,"providerObjectId"=COALESCE($5,"providerObjectId"),"updatedAt"=now() WHERE id=$1 AND state IN ('AMBIGUOUS','RECONCILIATION_REQUIRED')`, [id, state, status, note, providerObjectId]);
  }
}
