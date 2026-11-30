import { randomUUID } from "node:crypto";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { readRazorpayConfig } from "../providers/razorpay/config.mts";
import { createConfiguredRazorpayProvider } from "../providers/razorpay/local-fake-provider-runtime.mts";
import { PlanChangeExecutionError, type PlanChangeProvider } from "./plan-change-execution.service.mts";
import { isPlanChangeExecutionEnabled } from "./plan-change-execution.service.mts";
import {
  validatePlanChangeEvidence,
  validatePaymentEvidence,
  validateSubscriptionEvidence,
  type PlanChangePaymentValidationOutcome,
} from "./plan-change-evidence-validator.mts";
import type { RazorpayPayment } from "../providers/razorpay/razorpay-provider.mts";
import type { RazorpaySubscriptionSnapshot } from "../ports/billing-ports.mts";
import { verifyCheckoutSignature, verifyOrderSignature } from "../providers/razorpay/signatures.mts";

export interface ReconciliationWorkerResult {
  processed: number;
  succeeded: number;
  failed: number;
}

export interface ReconciliationWorkerMetrics {
  processed: number;
  succeeded: number;
  failed: number;
  inFlight: boolean;
  lastRunAt: Date | null;
  running: boolean;
}

export class PlanChangeReconciliationWorker {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private isTicking = false;
  private readonly maxAttempts = 5;

  private metrics: ReconciliationWorkerMetrics = {
    processed: 0,
    succeeded: 0,
    failed: 0,
    inFlight: false,
    lastRunAt: null,
    running: false,
  };

  constructor(
    private readonly provider?: PlanChangeProvider,
    private readonly keySecret?: string,
  ) {}

  getMetrics(): ReconciliationWorkerMetrics {
    return { ...this.metrics, running: this.running, inFlight: this.isTicking };
  }

  health(): { ready: boolean; running: boolean; processed: number; succeeded: number; failed: number } {
    return {
      ready: true,
      running: this.running,
      processed: this.metrics.processed,
      succeeded: this.metrics.succeeded,
      failed: this.metrics.failed,
    };
  }

  /**
   * Run one pass of reconciliation over operations requiring recovery.
   * Coordinates across PostgreSQL instances using FOR UPDATE SKIP LOCKED leases.
   */
  async runOnce(limit = 20): Promise<ReconciliationWorkerResult> {
    if (!isPlanChangeExecutionEnabled()) {
      return { processed: 0, succeeded: 0, failed: 0 };
    }

    const provider = this.provider ?? (() => {
      const cfg = readRazorpayConfig();
      return (cfg.enabled && cfg.billingMode !== "disabled") ? createConfiguredRazorpayProvider(cfg) : null;
    })();

    if (!provider) {
      return { processed: 0, succeeded: 0, failed: 0 };
    }

    const leaseToken = randomUUID();
    const leaseDurationSeconds = 60;
    const leaseExpiresAt = new Date(Date.now() + leaseDurationSeconds * 1000);

    // 1. Acquire lease on eligible operations using FOR UPDATE SKIP LOCKED
    const leasedOperations = await prisma.$transaction(async (tx) => {
      const candidates = await tx.$queryRaw<Array<{ id: string; attemptCount: number; fencingGeneration: number }>>`
        SELECT id, "attemptCount", "fencingGeneration" FROM plan_change_payment_operations
        WHERE (
          status IN ('PROVIDER_UPDATE_PENDING', 'PROVIDER_CONFIRMED', 'RECONCILIATION_REQUIRED')
          OR (status = 'AUTHORIZATION_PENDING' AND "expiresAt" < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'))
        )
          AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'))
          AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'))
          AND "attemptCount" < ${this.maxAttempts}
        ORDER BY "createdAt" ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      `;

      if (!candidates.length) return [];

      const claimed: Array<{ id: string; fencingGeneration: number }> = [];
      for (const candidate of candidates) {
        const rows = await tx.$queryRaw<Array<{ id: string; fencingGeneration: number }>>`
          UPDATE plan_change_payment_operations
          SET "leaseToken" = ${leaseToken},
              "leaseExpiresAt" = ${leaseExpiresAt},
              "fencingGeneration" = "fencingGeneration" + 1,
              "attemptCount" = "attemptCount" + 1,
              "lastAttemptAt" = CURRENT_TIMESTAMP,
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${candidate.id}
            AND "fencingGeneration" = ${candidate.fencingGeneration}
            AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < clock_timestamp())
          RETURNING id, "fencingGeneration"
        `;
        if (rows[0]) claimed.push(rows[0]);
      }
      return claimed;
    });

    if (!leasedOperations.length) {
      return { processed: 0, succeeded: 0, failed: 0 };
    }

    let processed = 0;
    let succeeded = 0;
    let failed = 0;

    for (const { id: opId, fencingGeneration } of leasedOperations) {
      processed++;
      this.metrics.processed++;
      this.metrics.lastRunAt = new Date();

      try {
        await this.reconcileSingleOperation(opId, provider, leaseToken, fencingGeneration);
        succeeded++;
        this.metrics.succeeded++;
      } catch (err) {
        failed++;
        this.metrics.failed++;
        await this.handleOperationFailure(opId, leaseToken, fencingGeneration, err);
      }
    }

    return { processed, succeeded, failed };
  }

  private async renewLease(opId: string, leaseToken: string, fencingGeneration: number, extensionSeconds = 60): Promise<boolean> {
    const updated = await prisma.$executeRaw`
      UPDATE plan_change_payment_operations
      SET "leaseExpiresAt" = CURRENT_TIMESTAMP + (${extensionSeconds} * interval '1 second'),
          "updatedAt" = CURRENT_TIMESTAMP
      WHERE id = ${opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
    `;
    return updated > 0;
  }

  private async handleOperationFailure(opId: string, leaseToken: string, fencingGeneration: number, err: unknown) {
    const errorMessage = err instanceof Error ? err.message : "Reconciliation error";

    // Read current attemptCount to calculate exponential backoff
    const rows = await prisma.$queryRaw<Array<{ attemptCount: number; planChangeRequestId: string; organizationId: string }>>`
      SELECT "attemptCount", "planChangeRequestId", "organizationId"
      FROM plan_change_payment_operations
      WHERE id = ${opId}
    `;

    if (!rows.length) return; // Already deleted

    const { attemptCount, planChangeRequestId, organizationId } = rows[0]!;

    // Non-retryable terminal errors: refunded payments, provider validation rejections, unauthorized states, expired authorizations
    const isValidationErr =
      err instanceof PlanChangeExecutionError ||
      (err as any)?.statusCode === 400 ||
      (err as any)?.statusCode === 409 ||
      errorMessage.toLowerCase().includes("refund") ||
      errorMessage.toLowerCase().includes("reverse") ||
      errorMessage.toLowerCase().includes("timestamp") ||
      errorMessage.toLowerCase().includes("missing") ||
      errorMessage.toLowerCase().includes("invalid") ||
      errorMessage.toLowerCase().includes("malformed") ||
      errorMessage.includes("does not match") ||
      errorMessage.includes("must be after") ||
      errorMessage.includes("lacks authoritative") ||
      errorMessage.includes("unauthorized status") ||
      errorMessage.includes("unauthorized state") ||
      errorMessage.toLowerCase().includes("authorization expired") ||
      errorMessage.toLowerCase().includes("operation expired") ||
      errorMessage.toLowerCase().includes("window has expired");

    if (isValidationErr) {
      const isRefundOrExpired =
        errorMessage.toLowerCase().includes("refund") ||
        errorMessage.toLowerCase().includes("reverse") ||
        errorMessage.toLowerCase().includes("expired");
      const rowsUpdated = await prisma.$executeRaw`
        UPDATE plan_change_payment_operations
        SET status = ${isRefundOrExpired ? 'FAILED' : 'RECONCILIATION_REQUIRED'},
            "failureReason" = ${errorMessage},
            "leaseToken" = NULL,
            "leaseExpiresAt" = NULL,
            "nextAttemptAt" = NULL,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
      `;
      if (rowsUpdated > 0) {
        await prisma.$executeRaw`
          INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
          VALUES (${randomUUID()}, ${organizationId}, 'system:reconciliation-worker', 'PlanChange.ReconciliationValidationFailed',
            'SubscriptionPlanChangeRequest', ${opId},
            ${JSON.stringify({ opId, requestId: planChangeRequestId, error: errorMessage })}::jsonb,
            CURRENT_TIMESTAMP)
        `;
      }
      return;
    }

    if (attemptCount >= this.maxAttempts) {
      // Terminal manual-review state
      const rowsUpdated = await prisma.$executeRaw`
        UPDATE plan_change_payment_operations
        SET status = 'RECONCILIATION_REQUIRED',
            "failureReason" = ${`Max retry attempts (${this.maxAttempts}) exceeded; manual operational review required. Last error: ${errorMessage}`},
            "leaseToken" = NULL,
            "leaseExpiresAt" = NULL,
            "nextAttemptAt" = NULL,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
      `;

      if (rowsUpdated > 0) {
        await prisma.$executeRaw`
          INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
          VALUES (${randomUUID()}, ${organizationId}, 'system:reconciliation-worker', 'PlanChange.ReconciliationMaxAttemptsExceeded',
            'SubscriptionPlanChangeRequest', ${planChangeRequestId},
            ${JSON.stringify({ opId, attemptCount, lastError: errorMessage, terminal: true })}::jsonb,
            CURRENT_TIMESTAMP)
        `;
      }
    } else {
      // Exponential backoff: 30s, 60s, 120s, 240s, max 300s
      const backoffSeconds = Math.min(300, 30 * Math.pow(2, Math.max(0, attemptCount - 1)));
      const nextAttempt = new Date(Date.now() + backoffSeconds * 1000);

      await prisma.$executeRaw`
        UPDATE plan_change_payment_operations
        SET status = 'RECONCILIATION_REQUIRED',
            "nextAttemptAt" = ${nextAttempt},
            "failureReason" = ${errorMessage},
            "leaseToken" = NULL,
            "leaseExpiresAt" = NULL,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
      `;
    }
  }

  private async reconcileSingleOperation(opId: string, provider: PlanChangeProvider, leaseToken: string, fencingGeneration: number) {
    // Renew lease before processing
    const hasLease = await this.renewLease(opId, leaseToken, fencingGeneration, 60);
    if (!hasLease) {
      throw new Error(`Worker was fenced before execution: leaseToken ${leaseToken} on operation ${opId} expired`);
    }

    const details = await prisma.$queryRaw<Array<{
      opId: string;
      opStatus: string;
      opExpiresAt: Date;
      paymentId: string | null;
      providerOrderId: string | null;
      providerSubscriptionId: string | null;
      organizationId: string;
      subscriptionId: string;
      subscriptionOrgId: string;
      subscriptionStatus: string;
      requestId: string;
      requestStatus: string;
      fromPlanPriceId: string;
      toPlanPriceId: string;
      fromRazorpayPlanId: string | null;
      toPlanId: string;
      toPlanCode: string;
      toInterval: "MONTH" | "YEAR";
      toAmountMinor: number;
      toCurrency: string;
      toRazorpayPlanId: string | null;
      destinationPriceApproved: boolean;
      razorpaySubscriptionId: string | null;
      currentPeriodStart: Date | null;
      currentPeriodEnd: Date | null;
      isExpired: boolean;
      providerSignature: string | null;
      failureReason: string | null;
      attemptCount: number;
      captureProvenAt: Date | null;
      captureEvidenceSource: string | null;
      mutationDispatchedAt: Date | null;
    }>>`
      SELECT op.id AS "opId", op.status AS "opStatus", op."expiresAt" AS "opExpiresAt",
             (op."expiresAt" < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')) AS "isExpired", op."paymentId",
             op."providerSignature", op."failureReason", op."attemptCount",
             op."captureProvenAt", op."captureEvidenceSource", op."mutationDispatchedAt",
             op."providerOrderId", op."providerSubscriptionId", op."organizationId",
             op."subscriptionId", sub."organizationId" AS "subscriptionOrgId", sub.status::text AS "subscriptionStatus",
             op."planChangeRequestId" AS "requestId",
             req.status AS "requestStatus", req."fromPlanPriceId", req."toPlanPriceId",
             from_price."razorpayPlanId" AS "fromRazorpayPlanId",
             to_plan.id AS "toPlanId", to_plan.code AS "toPlanCode",
             to_price.interval::text AS "toInterval", to_price."amountMinor" AS "toAmountMinor",
             to_price.currency AS "toCurrency", to_price."razorpayPlanId" AS "toRazorpayPlanId",
             to_price."isApproved" AS "destinationPriceApproved",
             sub."razorpaySubscriptionId", sub."currentPeriodStart", sub."currentPeriodEnd"
      FROM plan_change_payment_operations op
      JOIN subscription_plan_change_requests req ON req.id = op."planChangeRequestId"
      JOIN organization_subscriptions sub ON sub.id = op."subscriptionId"
      JOIN plan_prices from_price ON from_price.id = req."fromPlanPriceId"
      JOIN plan_prices to_price ON to_price.id = op."planPriceId"
      JOIN plans to_plan ON to_plan.id = to_price."planId"
      WHERE op.id = ${opId} AND op."leaseToken" = ${leaseToken} AND op."fencingGeneration" = ${fencingGeneration}
      LIMIT 1
    `;

    const row = details[0];
    if (!row) return; // Fenced or deleted

    const ALLOWED_RECONCILE_REQUEST_STATES = new Set([
      "APPROVED",
      "AWAITING_AUTHORIZATION",
      "AUTHORIZATION_PENDING",
      "PAYMENT_PENDING",
      "PAYMENT_VERIFIED",
      "PROVIDER_UPDATE_PENDING",
      "PROVIDER_CONFIRMED",
      "RECONCILIATION_REQUIRED",
    ]);

    if (!ALLOWED_RECONCILE_REQUEST_STATES.has(row.requestStatus.toUpperCase())) {
      const isWithdrawn = row.requestStatus.toUpperCase() === "WITHDRAWN";
      await prisma.$executeRaw`
        UPDATE plan_change_payment_operations
        SET status = ${isWithdrawn ? 'WITHDRAWN' : 'FAILED'},
            "failureReason" = ${`Associated plan-change request is in unauthorized status: ${row.requestStatus}`},
            "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${row.opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
      `;
      return;
    }

    const ALLOWED_RECONCILE_OP_STATES = new Set([
      "AUTHORIZATION_PENDING",
      "PAYMENT_VERIFIED",
      "PROVIDER_UPDATE_PENDING",
      "PROVIDER_CONFIRMED",
      "RECONCILIATION_REQUIRED",
    ]);

    if (!ALLOWED_RECONCILE_OP_STATES.has(row.opStatus.toUpperCase())) {
      await prisma.$executeRaw`
        UPDATE plan_change_payment_operations
        SET status = 'FAILED',
            "failureReason" = ${`Payment operation is in unauthorized state: ${row.opStatus}`},
            "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${row.opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
      `;
      return;
    }

    // Guard against expired authorizations in AUTHORIZATION_PENDING state.
    // IMPORTANT: Do NOT terminate before fetching provider payment evidence.
    // A payment may have been captured within the authorization window even if
    // the authorization has since expired. We evaluate expiry AFTER fetching evidence.
    // If paymentId is missing (no payment was ever submitted), expire immediately.
    const isOperationExpiredOrMarked =
      row.opStatus === "AUTHORIZATION_PENDING" &&
      (row.isExpired || new Date(row.opExpiresAt).getTime() < Date.now());

    if (isOperationExpiredOrMarked && !row.paymentId) {
      // No payment ID means the buyer never submitted payment in the authorization window
      const rowsUpdated = await prisma.$executeRaw`
        UPDATE plan_change_payment_operations
        SET status = 'FAILED',
            "failureReason" = 'Payment operation authorization expired and no payment was submitted',
            "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${row.opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
      `;
      if (rowsUpdated > 0) {
        await prisma.$executeRaw`
          INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
          VALUES (${randomUUID()}, ${row.organizationId}, 'system:reconciliation-worker', 'PlanChange.ReconciliationValidationFailed',
            'SubscriptionPlanChangeRequest', ${row.opId},
            ${JSON.stringify({ opId: row.opId, error: "Payment operation authorization expired without submitted payment" })}::jsonb,
            CURRENT_TIMESTAMP)
        `;
      }
      return;
    }
    // Note: If paymentId is present and operation is expired, we continue below to
    // fetch and evaluate provider payment evidence before making a terminal decision.

    // 2. Guard against missing paymentId on operation
    if (!row.paymentId) {
      await prisma.$executeRaw`
        UPDATE plan_change_payment_operations
        SET status = 'RECONCILIATION_REQUIRED',
            "failureReason" = 'Missing captured payment identifier on operation',
            "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${row.opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
      `;
      return;
    }

    // 3. Authenticate and validate captured payment with provider
    const leasePaymentOk = await this.renewLease(row.opId, leaseToken, fencingGeneration, 60);
    if (!leasePaymentOk) {
      throw new Error(`Worker lost lease before payment fetch: leaseToken ${leaseToken} on operation ${row.opId} expired`);
    }
    let providerPayment: RazorpayPayment;
    try {
      providerPayment = await provider.fetchPayment(row.paymentId);
    } catch (paymentErr) {
      throw new Error(`Provider payment fetch failed for ${row.paymentId}: ${paymentErr instanceof Error ? paymentErr.message : "unknown error"}`);
    }

    // MANDATORY PREREQUISITE: Validate all payment evidence BEFORE any subscription mutation!
    const rzpSubId = row.razorpaySubscriptionId ?? row.providerSubscriptionId;
    const destPlanId = row.toRazorpayPlanId;
    const expectedSourcePlanId = row.fromRazorpayPlanId;

    if (!rzpSubId || !destPlanId) {
      await prisma.$executeRaw`
        UPDATE plan_change_payment_operations
        SET status = 'RECONCILIATION_REQUIRED',
            "failureReason" = 'Missing provider subscription or plan identifier',
            "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${row.opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
      `;
      return;
    }

    let paymentOutcome: PlanChangePaymentValidationOutcome;
    try {
      paymentOutcome = validatePaymentEvidence(
        {
          organizationId: row.organizationId,
          subscriptionOrganizationId: row.subscriptionOrgId,
          requestId: row.requestId,
          requestStatus: row.requestStatus,
          operationId: row.opId,
          operationStatus: row.opStatus,
          operationExpiresAt: row.opExpiresAt,
          isExpired: row.isExpired || (row.opExpiresAt ? new Date(row.opExpiresAt).getTime() < Date.now() : true),
          captureProvenAt: row.captureProvenAt,
          captureEvidenceSource: row.captureEvidenceSource,
          subscriptionId: row.subscriptionId,
          subscriptionStatus: row.subscriptionStatus,
          razorpaySubscriptionId: rzpSubId,
          toPlanPriceId: row.toPlanPriceId,
          toPlanCode: row.toPlanCode,
          toInterval: row.toInterval,
          toAmountMinor: row.toAmountMinor,
          toCurrency: row.toCurrency,
          toRazorpayPlanId: destPlanId,
          destinationPriceApproved: row.destinationPriceApproved,
          providerOrderId: row.providerOrderId,
          providerSubscriptionId: row.providerSubscriptionId,
          paymentId: row.paymentId,
          signature: row.providerSignature ?? undefined,
          keySecret: this.keySecret,
          source: row.providerSignature ? "CHECKOUT_SIGNATURE" : "RECONCILIATION",
        },
        providerPayment,
      );
    } catch (valErr) {
      const isExpiredAuthPending =
        row.opStatus === "AUTHORIZATION_PENDING" &&
        (row.isExpired || (row.opExpiresAt && new Date(row.opExpiresAt).getTime() < Date.now()));

      const statusCode = (valErr as any)?.statusCode ?? 500;
      const errorMsg = valErr instanceof Error ? valErr.message : String(valErr);
      const isBadData =
        isExpiredAuthPending ||
        statusCode === 400 ||
        (statusCode === 409 &&
          (errorMsg.includes("mismatch") ||
            errorMsg.includes("refund") ||
            errorMsg.includes("reverse") ||
            errorMsg.includes("after operation authorization expired") ||
            errorMsg.includes("created at") ||
            errorMsg.includes("another order") ||
            errorMsg.includes("another subscription")));
      const targetStatus = isBadData ? "FAILED" : "RECONCILIATION_REQUIRED";
      const reason = valErr instanceof Error ? valErr.message : "Payment evidence validation failed";

      await prisma.$executeRaw`
        UPDATE plan_change_payment_operations
        SET status = ${targetStatus},
            "failureReason" = ${reason},
            "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${row.opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
      `;
      await prisma.$executeRaw`
        INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
        VALUES (${randomUUID()}, ${row.organizationId}, 'system:reconciliation-worker', 'PlanChange.ReconciliationValidationFailed',
          'SubscriptionPlanChangeRequest', ${row.opId},
          ${JSON.stringify({ opId: row.opId, error: reason, targetStatus })}::jsonb,
          CURRENT_TIMESTAMP)
      `;
      return;
    }

    // Persist verified capture evidence provenance if not already recorded
    if (!row.captureProvenAt && paymentOutcome.captureProvenAt) {
      await prisma.$executeRaw`
        UPDATE plan_change_payment_operations
        SET "captureProvenAt" = ${paymentOutcome.captureProvenAt},
            "captureEvidenceSource" = ${paymentOutcome.captureEvidenceSource},
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${row.opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
      `;
    }

    // 5. Check authoritative provider subscription state BEFORE attempting mutation
    const leaseSubOk = await this.renewLease(row.opId, leaseToken, fencingGeneration, 60);
    if (!leaseSubOk) {
      throw new Error(`Worker lost lease before subscription fetch: leaseToken ${leaseToken} on operation ${row.opId} expired`);
    }
    if (!provider.fetchSubscription) {
      throw new Error("Provider does not support subscription fetch for safe reconciliation");
    }

    let fetchedSnapshot: RazorpaySubscriptionSnapshot;
    try {
      fetchedSnapshot = await provider.fetchSubscription(rzpSubId);
    } catch (fetchErr) {
      // Ambiguous outcome safety: if fetch fails, DO NOT issue an update mutation!
      throw new Error(`Ambiguous provider outcome: fetchSubscription failed (${fetchErr instanceof Error ? fetchErr.message : "network error"}); avoiding duplicate mutation`);
    }

    let finalSnapshot: RazorpaySubscriptionSnapshot;
    const currentProviderPlanId = (fetchedSnapshot as any).planId ?? fetchedSnapshot.planId;

    if (currentProviderPlanId === destPlanId) {
      // Provider ALREADY has the destination plan applied!
      finalSnapshot = fetchedSnapshot;
    } else {
      // Priority 2: Require exact expected source or destination plan identity
      // Fail closed when source plan mapping is missing or unexpected
      if (!expectedSourcePlanId) {
        const rowsUpdated = await prisma.$executeRaw`
          UPDATE plan_change_payment_operations
          SET status = 'RECONCILIATION_REQUIRED',
              "failureReason" = 'Expected source provider plan identifier is missing; mutation blocked',
              "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${row.opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
        `;
        if (rowsUpdated > 0) {
          await prisma.$executeRaw`
            INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
            VALUES (${randomUUID()}, ${row.organizationId}, 'system:reconciliation-worker', 'PlanChange.ReconciliationValidationFailed',
              'SubscriptionPlanChangeRequest', ${row.opId},
              ${JSON.stringify({ opId: row.opId, error: "Missing source plan mapping" })}::jsonb,
              CURRENT_TIMESTAMP)
          `;
        }
        return;
      }
      if (currentProviderPlanId !== expectedSourcePlanId) {
        const rowsUpdated = await prisma.$executeRaw`
          UPDATE plan_change_payment_operations
          SET status = 'RECONCILIATION_REQUIRED',
              "failureReason" = ${`Provider subscription plan (${currentProviderPlanId}) matches neither expected source plan (${expectedSourcePlanId}) nor destination plan (${destPlanId}); mutation blocked`},
              "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${row.opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
        `;
        if (rowsUpdated > 0) {
          await prisma.$executeRaw`
            INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
            VALUES (${randomUUID()}, ${row.organizationId}, 'system:reconciliation-worker', 'PlanChange.ReconciliationValidationFailed',
              'SubscriptionPlanChangeRequest', ${row.opId},
              ${JSON.stringify({ opId: row.opId, error: "Unexpected remote plan", currentPlan: currentProviderPlanId, expectedSource: expectedSourcePlanId })}::jsonb,
              CURRENT_TIMESTAMP)
          `;
        }
        return;
      }

      if (row.mutationDispatchedAt != null || (row.opStatus === "PROVIDER_UPDATE_PENDING" && row.failureReason === "MUTATION_DISPATCHED")) {
        // Prior worker already dispatched a mutation. Because provider is still on source plan,
        // that prior mutation may still be in flight. Do not issue a second mutation.
        const rowsUpdated = await prisma.$executeRaw`
          UPDATE plan_change_payment_operations
          SET status = 'RECONCILIATION_REQUIRED',
              "failureReason" = 'Ambiguous in-flight provider mutation: prior mutation was dispatched but remote subscription still on source plan; duplicate mutation blocked',
              "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${row.opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
        `;
        if (rowsUpdated > 0) {
          await prisma.$executeRaw`
            INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
            VALUES (${randomUUID()}, ${row.organizationId}, 'system:reconciliation-worker', 'PlanChange.AmbiguousInFlightMutationBlocked',
              'SubscriptionPlanChangeRequest', ${row.opId},
              ${JSON.stringify({ opId: row.opId, reason: "Prior mutation in flight; duplicate mutation blocked" })}::jsonb,
              CURRENT_TIMESTAMP)
          `;
        }
        return;
      }

      // Provider is still on the previous plan; safe to execute update
      if (!provider.updateSubscription) {
        throw new Error("Provider does not support subscription updates");
      }

      // Persist mutation dispatch intent before dispatching external mutation
      const dispatchIntent = await prisma.$executeRaw`
        UPDATE plan_change_payment_operations
        SET status = 'PROVIDER_UPDATE_PENDING',
            "failureReason" = 'MUTATION_DISPATCHED',
            "mutationDispatchedAt" = CURRENT_TIMESTAMP,
            "attemptCount" = "attemptCount" + 1,
            "lastAttemptAt" = CURRENT_TIMESTAMP,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${row.opId}
          AND "leaseToken" = ${leaseToken}
          AND "fencingGeneration" = ${fencingGeneration}
          AND "leaseExpiresAt" > clock_timestamp()
          AND status IN ('PROVIDER_UPDATE_PENDING', 'RECONCILIATION_REQUIRED')
          AND "mutationDispatchedAt" IS NULL
      `;
      if (dispatchIntent !== 1) {
        throw new Error(`Worker was fenced or a provider mutation was already dispatched for operation ${row.opId}`);
      }

      const leasePreUpdateOk = await this.renewLease(row.opId, leaseToken, fencingGeneration, 60);
      if (!leasePreUpdateOk) {
        throw new Error(`Worker lost lease before mutation on operation ${row.opId}; leaseToken ${leaseToken} expired or claimed by another worker`);
      }

      let heartbeatLost = false;
      const heartbeatTimer = setInterval(async () => {
        try {
          const ok = await this.renewLease(row.opId, leaseToken, fencingGeneration, 60);
          if (!ok) {
            heartbeatLost = true;
            clearInterval(heartbeatTimer);
          }
        } catch {
          heartbeatLost = true;
          clearInterval(heartbeatTimer);
        }
      }, 10_000);
      heartbeatTimer.unref();

      try {
        const updated = await provider.updateSubscription(rzpSubId, {
          planId: destPlanId,
          scheduleChangeAt: "now",
        });
        finalSnapshot = updated;
      } catch (updateErr) {
        // If update fails, check with fetchSubscription to see if it took effect
        try {
          const recheck = await provider.fetchSubscription(rzpSubId);
          if (((recheck as any).planId ?? recheck.planId) === destPlanId) {
            finalSnapshot = recheck;
          } else {
            throw updateErr;
          }
        } catch {
          throw new Error(`Provider subscription update failed: ${updateErr instanceof Error ? updateErr.message : "unknown error"}`);
        }
      } finally {
        clearInterval(heartbeatTimer);
      }

      const leasePostUpdateOk = await this.renewLease(row.opId, leaseToken, fencingGeneration, 60);
      if (!leasePostUpdateOk || heartbeatLost) {
        throw new Error(`Worker lost lease ownership during subscription update on operation ${row.opId}; leaseToken ${leaseToken} expired; aborting finalization`);
      }
    }

    // If finalSnapshot lacks period dates, re-fetch once to see if provider populated them
    if (!finalSnapshot.currentPeriodStart || !finalSnapshot.currentPeriodEnd) {
      try {
        const refreshed = await provider.fetchSubscription(rzpSubId);
        if (refreshed.currentPeriodStart && refreshed.currentPeriodEnd) {
          finalSnapshot = refreshed;
        }
      } catch {
        // ignore
      }
    }

    // 6. Enforce subscription evidence validation
    const subscriptionOutcome = validateSubscriptionEvidence(
      {
        organizationId: row.organizationId,
        subscriptionOrganizationId: row.subscriptionOrgId,
        requestId: row.requestId,
        requestStatus: row.requestStatus,
        operationId: row.opId,
        operationStatus: row.opStatus,
        operationExpiresAt: row.opExpiresAt,
        subscriptionId: row.subscriptionId,
        subscriptionStatus: row.subscriptionStatus,
        razorpaySubscriptionId: rzpSubId,
        toPlanPriceId: row.toPlanPriceId,
        toPlanCode: row.toPlanCode,
        toInterval: row.toInterval,
        toAmountMinor: row.toAmountMinor,
        toCurrency: row.toCurrency,
        toRazorpayPlanId: destPlanId,
        destinationPriceApproved: row.destinationPriceApproved,
        providerOrderId: row.providerOrderId,
        providerSubscriptionId: row.providerSubscriptionId,
        paymentId: row.paymentId,
        source: "RECONCILIATION",
      },
      finalSnapshot,
    );

    const { authoritativePeriodStart, authoritativePeriodEnd } = subscriptionOutcome;

    // 7. Commit PROVIDER_CONFIRMED with fencing token
    await prisma.$transaction(async (tx) => {
      const updatedOp = await tx.$executeRaw`
        UPDATE plan_change_payment_operations
        SET status = 'PROVIDER_CONFIRMED', "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${row.opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
      `;
      if (updatedOp === 0) {
        throw new Error(`Worker was fenced before confirmation: leaseToken ${leaseToken} is invalid`);
      }
      await tx.$executeRaw`
        UPDATE subscription_plan_change_requests
        SET status = 'PROVIDER_CONFIRMED', "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${row.requestId}
      `;
    });

    // 8. Transaction 3: Entitlement Activation, History, and Completion
    // Fenced on leaseToken to guarantee no stale worker can finalize!
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan-change-execution:${row.organizationId}`}))`;

      // Verify fencing token on final operation write
      const updatedOp = await tx.$executeRaw`
        UPDATE plan_change_payment_operations
        SET status = 'COMPLETED', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = ${now}
        WHERE id = ${row.opId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${fencingGeneration}
      `;

      if (updatedOp === 0) {
        throw new Error(`Worker was fenced during finalization: leaseToken ${leaseToken} on operation ${row.opId} is no longer valid`);
      }

      // Record captured payment transaction
      await tx.$executeRaw`
        INSERT INTO payment_transactions
          (id, "organizationId", "subscriptionId", "idempotencyKey", "razorpayPaymentId", "amountMinor", currency, status, "createdAt", "updatedAt")
        VALUES
          (${randomUUID()}, ${row.organizationId}, ${row.subscriptionId},
           ${`plan-change-pay-${row.opId}`}, ${row.paymentId},
           ${row.toAmountMinor}, ${row.toCurrency}, 'SUCCEEDED'::"BillingPaymentStatus",
           ${now}, ${now})
        ON CONFLICT ("organizationId", "idempotencyKey") DO NOTHING
      `;

      // Update subscription with authoritative provider period dates
      await tx.$executeRaw`
        UPDATE organization_subscriptions
        SET "planPriceId" = ${row.toPlanPriceId},
            status = 'ACTIVE'::"BillingSubscriptionStatus",
            "currentPeriodStart" = ${authoritativePeriodStart},
            "currentPeriodEnd" = ${authoritativePeriodEnd},
            "updatedAt" = ${now}
        WHERE id = ${row.subscriptionId} AND "organizationId" = ${row.organizationId}
      `;

      // Update organization base planId
      await tx.$executeRaw`
        UPDATE organizations
        SET "planId" = ${row.toPlanId}, "updatedAt" = ${now}
        WHERE id = ${row.organizationId}
      `;

      // Record immutable subscription history
      await tx.$executeRaw`
        INSERT INTO subscription_history
          (id, "subscriptionId", "idempotencyKey", "fromStatus", "toStatus", source, reason, metadata, "occurredAt")
        VALUES
          (${randomUUID()}, ${row.subscriptionId}, ${`plan-change-reconcile-${row.opId}`},
           'ACTIVE'::"BillingSubscriptionStatus", 'ACTIVE'::"BillingSubscriptionStatus",
           'PLAN_CHANGE_UPGRADE', 'Plan upgrade completed via durable reconciliation worker',
           ${JSON.stringify({
             requestId: row.requestId,
             operationId: row.opId,
             fromPlanPriceId: row.fromPlanPriceId,
             toPlanPriceId: row.toPlanPriceId,
             planCode: row.toPlanCode,
             interval: row.toInterval,
             paymentId: row.paymentId,
             providerOrderId: row.providerOrderId,
             periodStart: authoritativePeriodStart.toISOString(),
             periodEnd: authoritativePeriodEnd.toISOString(),
           })}::jsonb,
           ${now})
        ON CONFLICT ("subscriptionId", "idempotencyKey") DO NOTHING
      `;

      // Mark request COMPLETED
      await tx.$executeRaw`
        UPDATE subscription_plan_change_requests
        SET status = 'COMPLETED', "updatedAt" = ${now}
        WHERE id = ${row.requestId}
      `;

      // Structured audit log
      await tx.$executeRaw`
        INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
        VALUES (${randomUUID()}, ${row.organizationId}, 'system:reconciliation-worker', 'PlanChange.ReconciledAndCompleted',
          'SubscriptionPlanChangeRequest', ${row.requestId},
          ${JSON.stringify({
            status: "COMPLETED",
            operationId: row.opId,
            newPlanCode: row.toPlanCode,
            newInterval: row.toInterval,
            paymentId: row.paymentId,
            effectiveFrom: authoritativePeriodStart.toISOString(),
            effectiveUntil: authoritativePeriodEnd.toISOString(),
          })}::jsonb,
          ${now})
      `;
    });
  }

  /**
   * Controlled application lifecycle startup.
   */
  start(intervalMs = 15_000): void {
    if (this.running) return;

    if (!isPlanChangeExecutionEnabled()) {
      return;
    }

    const cfg = (() => {
      try { return readRazorpayConfig(); } catch { return null; }
    })();
    if (this.provider == null && (!cfg || !cfg.enabled || cfg.billingMode === "disabled")) {
      return;
    }

    this.running = true;
    this.timer = setInterval(async () => {
      if (!this.running || this.isTicking) return;
      this.isTicking = true;
      try {
        await this.runOnce();
      } catch (err) {
        console.error("[plan-change-worker] periodic pass unhandled error:", err instanceof Error ? err.message : err);
      } finally {
        this.isTicking = false;
      }
    }, intervalMs);
    this.timer.unref();
    console.log(`[plan-change-worker] Started periodic reconciliation (${intervalMs}ms)`);
  }

  /**
   * Graceful application lifecycle shutdown.
   */
  async stop(timeoutMs = 5_000): Promise<boolean> {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    const start = Date.now();
    while (this.isTicking && Date.now() - start < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    const drained = !this.isTicking;
    if (!drained) {
      console.warn("[plan-change-worker] Shutdown timed out while pass in-flight; database leases will allow safe recovery.");
    } else {
      console.log("[plan-change-worker] Stopped cleanly.");
    }
    return drained;
  }

  async waitForIdle(timeoutMs = 5_000): Promise<void> {
    const start = Date.now();
    while (this.isTicking && Date.now() - start < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}
