import { randomUUID } from "node:crypto";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { planChangePolicyBlockers, type CommercialPolicy } from "../domain/commercial-policy.mts";
import { verifyCheckoutSignature, verifyOrderSignature } from "../providers/razorpay/signatures.mts";
import { readRazorpayConfig } from "../providers/razorpay/config.mts";
import { createConfiguredRazorpayProvider } from "../providers/razorpay/local-fake-provider-runtime.mts";
import type { RazorpayPayment } from "../providers/razorpay/razorpay-provider.mts";
import type { RazorpaySubscriptionSnapshot } from "../ports/billing-ports.mts";
import {
  PlanChangeExecutionError,
  validatePlanChangeEvidence,
  validatePaymentEvidence,
  validateSubscriptionEvidence,
  type PlanChangePaymentValidationOutcome,
} from "./plan-change-evidence-validator.mts";
import { decideExistingPlanChangeOperation, isPlanChangeWithdrawalUncertain } from "./plan-change-authorization-state.mts";
import { isRetryableTransactionConflict, withPlanChangeTransactionRetry } from "./postgres-transaction-retry.mts";
export { PlanChangeExecutionError };

export type PlanChangeLifecycleStatus =
  | "REQUESTED"
  | "UNDER_REVIEW"
  | "APPROVED"
  | "AWAITING_AUTHORIZATION"
  | "AUTHORIZATION_PENDING"
  | "PAYMENT_PENDING"
  | "PAYMENT_VERIFIED"
  | "PROVIDER_UPDATE_PENDING"
  | "PROVIDER_CONFIRMED"
  | "ENTITLEMENT_ACTIVATED"
  | "EXECUTION_PENDING"
  | "EXECUTED"
  | "COMPLETED"
  | "REJECTED"
  | "CANCELLED"
  | "WITHDRAWN"
  | "FAILED"
  | "RECONCILIATION_REQUIRED"
  | "EXPIRED"
  | "SCHEDULED";

const PLAN_TIER_RANK: Record<string, number> = {
  BASIC: 1,
  BUSINESS: 2,
  ENTERPRISE: 3,
};

export function isPlanChangeExecutionEnabled(env = process.env): boolean {
  return env.NODE_ENV === "test" || env.BILLING_PLAN_CHANGE_EXECUTION_ENABLED === "true";
}

export interface PlanChangeProvider {
  fetchPayment(paymentId: string): Promise<RazorpayPayment>;
  fetchSubscription?(subscriptionId: string): Promise<RazorpaySubscriptionSnapshot>;
  updateSubscription?(subscriptionId: string, input: { planId: string; scheduleChangeAt?: "now" | "cycle_end" }): Promise<RazorpaySubscriptionSnapshot>;
  createOrder?(input: { amount: number; currency: string; receipt: string; notes?: Record<string, string>; idempotencyKey?: string }): Promise<{ id: string; amount: number; currency: string; status: string }>;
  fetchOrder?(orderId: string): Promise<{ id: string; amount: number; currency: string; status: string }>;
}

export class PlanChangeExecutionService {
  constructor(
    private readonly provider?: PlanChangeProvider,
    private readonly keySecret?: string,
    private readonly testHooks?: {
      failTransaction2Commit?: boolean;
      failTransaction3?: boolean;
    },
  ) {}

  /**
   * Move a pending plan change request into administrative review.
   */
  async startReview(requestId: string, actorUserId: string) {
    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string; organizationId: string; status: string }>>`
        SELECT id, "organizationId", status FROM subscription_plan_change_requests
        WHERE id = ${requestId} FOR UPDATE
      `;
      const req = rows[0];
      if (!req) throw new PlanChangeExecutionError(404, "Plan change request not found");
      if (req.status !== "REQUESTED") {
        throw new PlanChangeExecutionError(409, `Cannot start review on a request with status ${req.status}`);
      }

      await tx.$executeRaw`
        UPDATE subscription_plan_change_requests
        SET status = 'PROCESSING', "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${requestId}
      `;

      await tx.$executeRaw`
        INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
        VALUES (${randomUUID()}, ${req.organizationId}, ${actorUserId}, 'PlanChangeRequest.UnderReview',
          'SubscriptionPlanChangeRequest', ${requestId}, ${JSON.stringify({ status: "UNDER_REVIEW" })}::jsonb, CURRENT_TIMESTAMP)
      `;

      return { id: requestId, status: "PROCESSING" as PlanChangeLifecycleStatus, lifecycleStatus: "UNDER_REVIEW" };
    });
  }

  /**
   * Decide on a plan change request.
   * If REJECTED -> status becomes REJECTED.
   * If APPROVED:
   *   - If UPGRADE -> status becomes AWAITING_AUTHORIZATION (requiring payment). Approval NEVER grants entitlements!
   *   - If DOWNGRADE -> status becomes SCHEDULED (effective at currentPeriodEnd, preserving current paid benefits).
   */
  async decide(input: {
    requestId: string;
    actorUserId: string;
    decision: "APPROVED" | "REJECTED";
    reason?: string;
    policy: CommercialPolicy;
  }) {
    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{
        id: string;
        organizationId: string;
        status: string;
        subscriptionId: string;
        fromPlanPriceId: string;
        toPlanPriceId: string;
        fromAmountMinor: number;
        toAmountMinor: number;
        fromPlanCode: string;
        toPlanCode: string;
        fromInterval: string;
        toInterval: string;
        cancelAtPeriodEnd: boolean;
        subscriptionStatus: string;
        currentPeriodEnd: Date;
      }>>`
        SELECT request.id, request."organizationId", request.status, request."subscriptionId",
          request."fromPlanPriceId", request."toPlanPriceId",
          from_price."amountMinor" AS "fromAmountMinor", to_price."amountMinor" AS "toAmountMinor",
          from_plan.code AS "fromPlanCode", to_plan.code AS "toPlanCode",
          from_price.interval::text AS "fromInterval", to_price.interval::text AS "toInterval",
          subscription."cancelAtPeriodEnd", subscription.status::text AS "subscriptionStatus",
          subscription."currentPeriodEnd"
        FROM subscription_plan_change_requests request
        JOIN organization_subscriptions subscription ON subscription.id = request."subscriptionId"
        JOIN plan_prices from_price ON from_price.id = request."fromPlanPriceId"
        JOIN plans from_plan ON from_plan.id = from_price."planId"
        JOIN plan_prices to_price ON to_price.id = request."toPlanPriceId"
        JOIN plans to_plan ON to_plan.id = to_price."planId"
        WHERE request.id = ${input.requestId}
        FOR UPDATE OF request, subscription
      `;

      const row = rows[0];
      if (!row) throw new PlanChangeExecutionError(404, "Plan change request not found");
      if (row.cancelAtPeriodEnd) {
        throw new PlanChangeExecutionError(409, "Subscription is scheduled for cancellation; cannot decide plan change");
      }
      if (row.subscriptionStatus !== "ACTIVE") {
        throw new PlanChangeExecutionError(409, "Subscription is not active; cannot decide plan change");
      }
      const isDowngrade = row.toAmountMinor < row.fromAmountMinor;
      const isUpgrade = !isDowngrade;

      // Handle idempotent replay of previous identical decision
      if (row.status === "APPROVED" || row.status === "SCHEDULED" || row.status === "AWAITING_AUTHORIZATION") {
        if (input.decision === "APPROVED") {
          return {
            id: row.id,
            status: "APPROVED" as PlanChangeLifecycleStatus,
            lifecycleStatus: isDowngrade ? "SCHEDULED" : "AWAITING_AUTHORIZATION",
            replayed: true,
            providerUpdated: false,
            entitlementChanged: false,
            isUpgrade,
            isDowngrade,
            scheduledFor: isDowngrade ? row.currentPeriodEnd : null,
          };
        }
        throw new PlanChangeExecutionError(409, `Cannot decide a plan change request in status ${row.status}`);
      }
      if (row.status === "REJECTED") {
        if (input.decision === "REJECTED") {
          return {
            id: row.id,
            status: "REJECTED" as PlanChangeLifecycleStatus,
            lifecycleStatus: "REJECTED",
            replayed: true,
            providerUpdated: false,
            entitlementChanged: false,
          };
        }
        throw new PlanChangeExecutionError(409, `Cannot decide a plan change request in status ${row.status}`);
      }

      if (row.status !== "REQUESTED" && row.status !== "PROCESSING") {
        throw new PlanChangeExecutionError(409, `Cannot decide a plan change request in status ${row.status}`);
      }

      const reason = input.reason ?? (input.decision === "APPROVED" ? "Commercially approved by platform administrator" : "Rejected by platform administrator");

      if (input.decision === "REJECTED") {
        await tx.$executeRaw`
          UPDATE subscription_plan_change_requests
          SET status = 'REJECTED', "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${row.id}
        `;
        await tx.$executeRaw`
          INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
          VALUES (${randomUUID()}, ${row.organizationId}, ${input.actorUserId}, 'PlanChangeRequest.Rejected',
            'SubscriptionPlanChangeRequest', ${row.id}, ${JSON.stringify({ reason })}::jsonb, CURRENT_TIMESTAMP)
        `;
        return {
          id: row.id,
          status: "REJECTED" as PlanChangeLifecycleStatus,
          lifecycleStatus: "REJECTED",
          replayed: false,
          providerUpdated: false,
          entitlementChanged: false,
        };
      }

      // Check commercial policy blockers
      const blockers = planChangePolicyBlockers(input.policy);
      if (blockers.length > 0 && !isPlanChangeExecutionEnabled()) {
        throw new PlanChangeExecutionError(409, `Commercial policy decision required: ${blockers.join("; ")}`);
      }

      const nextStatus = isDowngrade ? "SCHEDULED" : "APPROVED";

      await tx.$executeRaw`
        UPDATE subscription_plan_change_requests
        SET status = ${nextStatus}, "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${row.id}
      `;

      await tx.$executeRaw`
        INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
        VALUES (${randomUUID()}, ${row.organizationId}, ${input.actorUserId},
          ${nextStatus === "SCHEDULED" ? "PlanChangeRequest.Scheduled" : "PlanChangeRequest.AwaitingAuthorization"},
          'SubscriptionPlanChangeRequest', ${row.id},
          ${JSON.stringify({ reason, isUpgrade, isDowngrade, nextStatus, scheduledFor: isDowngrade ? row.currentPeriodEnd : null })}::jsonb,
          CURRENT_TIMESTAMP)
      `;

      return {
        id: row.id,
        status: "APPROVED" as PlanChangeLifecycleStatus,
        lifecycleStatus: isDowngrade ? "SCHEDULED" : "AWAITING_AUTHORIZATION",
        replayed: false,
        providerUpdated: false,
        entitlementChanged: false,
        isUpgrade,
        isDowngrade,
        scheduledFor: isDowngrade ? row.currentPeriodEnd : null,
      };
    });
  }

  /**
   * Buyer initiates payment authorization for an upgrade.
   */
  async authorizePayment(input: {
    organizationId: string;
    requestId: string;
    actorUserId: string;
    idempotencyKey: string;
  }) {
    if (!isPlanChangeExecutionEnabled()) {
      throw new PlanChangeExecutionError(409, "Plan change execution is currently awaiting production commercial authorization");
    }

    const provider = this.provider ?? (() => {
      const cfg = readRazorpayConfig();
      return cfg.enabled ? createConfiguredRazorpayProvider(cfg) : null;
    })();

    if (!provider) {
      throw new PlanChangeExecutionError(503, "Payment provider is not configured for authorization");
    }

    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{
        id: string; organizationId: string; status: string; subscriptionId: string;
        toPlanPriceId: string; toPlanCode: string; toInterval: "MONTH" | "YEAR";
        toAmountMinor: number; toCurrency: string; toRazorpayPlanId: string | null;
        cancelAtPeriodEnd: boolean; subscriptionStatus: string; razorpaySubscriptionId: string | null;
      }>>`
        SELECT request.id, request."organizationId", request.status, request."subscriptionId",
          request."toPlanPriceId",
          to_plan.code AS "toPlanCode", to_price.interval::text AS "toInterval",
          to_price."amountMinor" AS "toAmountMinor", to_price.currency AS "toCurrency",
          to_price."razorpayPlanId" AS "toRazorpayPlanId",
          subscription."cancelAtPeriodEnd", subscription.status::text AS "subscriptionStatus",
          subscription."razorpaySubscriptionId"
        FROM subscription_plan_change_requests request
        JOIN organization_subscriptions subscription ON subscription.id = request."subscriptionId"
        JOIN plan_prices to_price ON to_price.id = request."toPlanPriceId"
        JOIN plans to_plan ON to_plan.id = to_price."planId"
        WHERE request.id = ${input.requestId} AND request."organizationId" = ${input.organizationId}
        FOR UPDATE OF request, subscription
      `;
      const row = rows[0];
      if (!row) throw new PlanChangeExecutionError(404, "Plan change request not found");
      if (row.cancelAtPeriodEnd) throw new PlanChangeExecutionError(409, "Subscription is scheduled for cancellation; cannot authorize payment");
      if (row.subscriptionStatus !== "ACTIVE") throw new PlanChangeExecutionError(409, "Subscription is not active; cannot authorize payment");
      if (row.status !== "APPROVED" && row.status !== "PROCESSING" && row.status !== "AUTHORIZATION_PENDING") {
        throw new PlanChangeExecutionError(409, `Request is in status ${row.status}; payment authorization cannot be initiated`);
      }

      // Use PostgreSQL time and never replace an operation whose provider
      // outcome could still be payable or in flight.
      const existingOps = await tx.$queryRaw<Array<{
        id: string; providerOrderId: string | null; providerSubscriptionId: string | null;
        status: string; expiresAt: Date; paymentId: string | null;
        mutationDispatchedAt: Date | null; hasActiveLease: boolean; authorizationUnexpired: boolean;
      }>>`
        SELECT id, "providerOrderId", "providerSubscriptionId", status, "expiresAt", "paymentId",
          "mutationDispatchedAt",
          ("leaseToken" IS NOT NULL AND "leaseExpiresAt" > clock_timestamp()) AS "hasActiveLease",
          (status='AUTHORIZATION_PENDING' AND "expiresAt" > clock_timestamp()) AS "authorizationUnexpired"
        FROM plan_change_payment_operations
        WHERE "planChangeRequestId" = ${row.id} AND "organizationId" = ${input.organizationId}
        ORDER BY "createdAt" DESC
        LIMIT 1
      `;
      const existingOp = existingOps[0];
      const existingDecision = decideExistingPlanChangeOperation(existingOp ?? null);
      if (existingOp && existingDecision?.kind === "REUSE_AUTHORIZATION") {
        return {
          id: row.id,
          operationId: existingOp.id,
          status: "AUTHORIZATION_PENDING" as PlanChangeLifecycleStatus,
          lifecycleStatus: "AUTHORIZATION_PENDING",
          target: {
            planCode: row.toPlanCode,
            interval: row.toInterval,
            amountMinor: row.toAmountMinor,
            currency: row.toCurrency,
            razorpayPlanId: row.toRazorpayPlanId,
          },
          providerOrder: existingOp.providerOrderId ? {
            id: existingOp.providerOrderId,
            amount: row.toAmountMinor,
            currency: row.toCurrency,
          } : null,
          providerSubscriptionId: existingOp.providerSubscriptionId ?? row.razorpaySubscriptionId,
          expiresAt: existingOp.expiresAt,
          replayed: true,
        };
      }
      if (existingOp && existingDecision?.kind === "BLOCK_UNCERTAIN") {
        throw new PlanChangeExecutionError(409, existingDecision.reason);
      }

      // Mandatory server-owned provider order creation
      if (!provider.createOrder) {
        throw new PlanChangeExecutionError(503, "Payment provider does not support order creation; authorization cannot proceed");
      }

      let providerOrderId: string;
      try {
        const receipt = `rcpt_${row.id.replace(/-/g, "").slice(0, 16)}_${Date.now()}`.slice(0, 40);
        const order = await provider.createOrder({
          amount: row.toAmountMinor,
          currency: row.toCurrency,
          receipt,
          notes: {
            organizationId: input.organizationId,
            requestId: row.id,
            subscriptionId: row.subscriptionId,
            toPlanCode: row.toPlanCode,
          },
          idempotencyKey: input.idempotencyKey,
        });
        if (!order?.id || typeof order.id !== "string" || !order.id.trim()) {
          throw new Error("Provider order creation returned an invalid or empty order ID");
        }
        if (order.amount !== row.toAmountMinor || order.currency.toUpperCase() !== row.toCurrency.toUpperCase()) {
          throw new Error(`Provider order amount/currency (${order.amount} ${order.currency}) does not match requested price (${row.toAmountMinor} ${row.toCurrency})`);
        }
        providerOrderId = order.id;
      } catch (orderErr) {
        throw new PlanChangeExecutionError(502, `Failed to create provider payment authorization order: ${orderErr instanceof Error ? orderErr.message : "provider error"}`);
      }

      const operationId = randomUUID();
      const insertedOperation = await tx.$queryRaw<Array<{ expiresAt: Date }>>`
        INSERT INTO plan_change_payment_operations (
          id, "organizationId", "planChangeRequestId", "subscriptionId",
          "planPriceId", "amountMinor", currency, "providerOrderId",
          "providerSubscriptionId", "idempotencyKey", status, "expiresAt", "createdAt", "updatedAt"
        ) VALUES (
          ${operationId}, ${input.organizationId}, ${row.id}, ${row.subscriptionId},
          ${row.toPlanPriceId}, ${row.toAmountMinor}, ${row.toCurrency}, ${providerOrderId},
          ${row.razorpaySubscriptionId ?? null}, ${input.idempotencyKey},
          'AUTHORIZATION_PENDING', (clock_timestamp() + interval '30 minutes') AT TIME ZONE 'UTC',
          CURRENT_TIMESTAMP AT TIME ZONE 'UTC', CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
        ) RETURNING ("expiresAt" AT TIME ZONE 'UTC') AS "expiresAt"
      `;
      const expiresAt = insertedOperation[0]?.expiresAt;
      if (!expiresAt) throw new PlanChangeExecutionError(500, "Database did not return the authorization expiry");

      await tx.$executeRaw`
        UPDATE subscription_plan_change_requests
        SET status = 'AUTHORIZATION_PENDING', "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${row.id}
      `;

      await tx.$executeRaw`
        INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
        VALUES (${randomUUID()}, ${row.organizationId}, ${input.actorUserId}, 'PlanChange.AuthorizationPending',
          'SubscriptionPlanChangeRequest', ${row.id},
          ${JSON.stringify({
            operationId,
            providerOrderId,
            toPlanCode: row.toPlanCode,
            toInterval: row.toInterval,
            amountMinor: row.toAmountMinor,
            currency: row.toCurrency,
            expiresAt: expiresAt.toISOString(),
          })}::jsonb,
          CURRENT_TIMESTAMP)
      `;

      return {
        id: row.id,
        operationId,
        status: "AUTHORIZATION_PENDING" as PlanChangeLifecycleStatus,
        lifecycleStatus: "AUTHORIZATION_PENDING",
        target: {
          planCode: row.toPlanCode,
          interval: row.toInterval,
          amountMinor: row.toAmountMinor,
          currency: row.toCurrency,
          razorpayPlanId: row.toRazorpayPlanId,
        },
        providerOrder: {
          id: providerOrderId,
          amount: row.toAmountMinor,
          currency: row.toCurrency,
        },
        providerSubscriptionId: row.razorpaySubscriptionId,
        expiresAt,
        replayed: false,
      };
    });
  }

  /**
   * Confirm verified captured payment and execute the upgrade transition.
   * Crash-safe multi-phase protocol:
   *   Transaction 1: Validations, eligibility, replay checks, order binding, HMAC -> persists PROVIDER_UPDATE_PENDING.
   *   External Step: Calls provider subscription update outside DB transaction.
   *   Transaction 2: Persists PROVIDER_CONFIRMED durably.
   *   Phase 5: Verifies provider snapshot dates and destination plan.
   *   Transaction 3: Activates local entitlements, payment transaction, history -> persists COMPLETED.
   */
  async confirmPaymentAndExecute(input: {
    organizationId: string;
    requestId: string;
    actorUserId: string;
    payment: {
      paymentId: string;
      amountMinor?: number;
      currency?: string;
      subscriptionId?: string;
      signature?: string;
      orderId?: string;
      operationId?: string;
    };
    source?: "CHECKOUT_SIGNATURE" | "WEBHOOK" | "RECONCILIATION";
  }) {
    if (!isPlanChangeExecutionEnabled()) {
      throw new PlanChangeExecutionError(409, "Plan change execution is currently awaiting production commercial authorization");
    }

    if (!input.payment?.paymentId || typeof input.payment.paymentId !== "string" || !input.payment.paymentId.trim()) {
      throw new PlanChangeExecutionError(400, "Authoritative payment verification requires a valid payment identifier");
    }

    const provider = this.provider ?? (() => {
      const cfg = readRazorpayConfig();
      return cfg.enabled ? createConfiguredRazorpayProvider(cfg) : null;
    })();

    if (!provider) {
      throw new PlanChangeExecutionError(503, "Payment provider is not configured for authoritative verification");
    }

    const source = input.source ?? "CHECKOUT_SIGNATURE";
    const keySecret = this.keySecret ?? readRazorpayConfig().keySecret;

    // =========================================================================
    // TRANSACTION 1: Hardened Validation, Replay Checks, and Intent Persistence
    // =========================================================================
    const tx1Result = await (async () => {
      try {
        return await withPlanChangeTransactionRetry(() => prisma.$transaction(async (tx) => {
      // Concurrency lock on the organization
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan-change-execution:${input.organizationId}`}))`;

      const rows = await tx.$queryRaw<Array<{
        id: string; organizationId: string; status: string; subscriptionId: string;
        fromPlanPriceId: string; toPlanPriceId: string; toPlanId: string;
        toPlanCode: string; toInterval: "MONTH" | "YEAR";
        toAmountMinor: number; toCurrency: string; toRazorpayPlanId: string | null;
        fromRazorpayPlanId: string | null;
        destinationApproved: boolean;
        cancelAtPeriodEnd: boolean; subscriptionStatus: string;
        currentPeriodEnd: Date | null; currentPeriodStart: Date | null;
        razorpaySubscriptionId: string | null;
      }>>`
        SELECT request.id, request."organizationId", request.status, request."subscriptionId",
          request."fromPlanPriceId", request."toPlanPriceId",
          to_plan.id AS "toPlanId", to_plan.code AS "toPlanCode", to_price.interval::text AS "toInterval",
          to_price."amountMinor" AS "toAmountMinor", to_price.currency AS "toCurrency",
          to_price."razorpayPlanId" AS "toRazorpayPlanId",
          from_price."razorpayPlanId" AS "fromRazorpayPlanId",
          to_price."isApproved" AS "destinationApproved",
          subscription."cancelAtPeriodEnd", subscription.status::text AS "subscriptionStatus",
          subscription."currentPeriodEnd", subscription."currentPeriodStart",
          subscription."razorpaySubscriptionId"
        FROM subscription_plan_change_requests request
        JOIN organization_subscriptions subscription ON subscription.id = request."subscriptionId"
        JOIN plan_prices to_price ON to_price.id = request."toPlanPriceId"
        JOIN plans to_plan ON to_plan.id = to_price."planId"
        LEFT JOIN plan_prices from_price ON from_price.id = request."fromPlanPriceId"
        WHERE request.id = ${input.requestId} AND request."organizationId" = ${input.organizationId}
        FOR UPDATE OF request, subscription
      `;
      const row = rows[0];
      if (!row) throw new PlanChangeExecutionError(404, "Plan change request not found");

      // Fetch server-owned payment authorization operation FOR UPDATE
      const opRows = await tx.$queryRaw<Array<{
        id: string; organizationId: string; planChangeRequestId: string; subscriptionId: string;
        planPriceId: string; amountMinor: number; currency: string;
        providerOrderId: string | null; providerSubscriptionId: string | null;
        idempotencyKey: string; status: string; paymentId: string | null;
        expiresAt: Date; createdAt: Date; leaseToken: string | null;
        leaseExpiresAt: Date | null; fencingGeneration: number;
        mutationDispatchedAt: Date | null; captureProvenAt: Date | null; captureEvidenceSource: string | null;
        hasActiveLease: boolean;
      }>>`
        SELECT id, "organizationId", "planChangeRequestId", "subscriptionId",
               "planPriceId", "amountMinor", currency, "providerOrderId",
               "providerSubscriptionId", "idempotencyKey", status, "paymentId",
               "expiresAt", "createdAt", "leaseToken", "leaseExpiresAt",
               "fencingGeneration", "mutationDispatchedAt", "captureProvenAt", "captureEvidenceSource",
               ("leaseToken" IS NOT NULL AND "leaseExpiresAt" > clock_timestamp()) AS "hasActiveLease"
        FROM plan_change_payment_operations
        WHERE "planChangeRequestId" = ${row.id} AND "organizationId" = ${input.organizationId}
        ORDER BY "createdAt" DESC
        LIMIT 1
        FOR UPDATE
      `;
      const op = opRows[0];
      if (!op) {
        throw new PlanChangeExecutionError(404, "No payment authorization operation found for this plan change request");
      }
      const readExpiryAtDatabaseTime = async () => tx.$queryRaw<Array<{
        expiresAtUtc: Date; evaluationTime: Date; isExpired: boolean;
      }>>`
        SELECT ("expiresAt" AT TIME ZONE 'UTC') AS "expiresAtUtc", db_clock."evaluationTime",
          db_clock."evaluationTime" >= ("expiresAt" AT TIME ZONE 'UTC') AS "isExpired"
        FROM plan_change_payment_operations operation
        CROSS JOIN (SELECT clock_timestamp() AS "evaluationTime") db_clock
        WHERE operation.id = ${op.id} AND operation."organizationId" = ${input.organizationId}
      `;

      // -----------------------------------------------------------------------
      // PHASE 2: Completed Payment Replay Security Check
      // -----------------------------------------------------------------------
      if (row.status === "COMPLETED" || op.status === "COMPLETED") {
        if (!op.paymentId || op.paymentId !== input.payment.paymentId) {
          throw new PlanChangeExecutionError(409, "Payment identifier does not match recorded completed payment");
        }
        if (op.organizationId !== row.organizationId || op.subscriptionId !== row.subscriptionId || op.planPriceId !== row.toPlanPriceId) {
          throw new PlanChangeExecutionError(409, "Payment operation attributes do not match completed plan change request");
        }
        return {
          status: "COMPLETED" as PlanChangeLifecycleStatus,
          id: row.id,
          operationId: op.id,
          lifecycleStatus: "EXECUTED",
          replayed: true,
          providerUpdated: false,
          entitlementChanged: false,
          newPlanCode: row.toPlanCode,
          newInterval: row.toInterval,
          effectiveFrom: row.currentPeriodStart,
          effectiveUntil: row.currentPeriodEnd,
        };
      }

      // A synchronous confirmation does not inherit another request's or
      // worker's lease. A live owner remains authoritative until expiry.
      if (op.hasActiveLease) {
        throw new PlanChangeExecutionError(409, "Payment verification is already being processed; refresh status after reconciliation");
      }

      // -----------------------------------------------------------------------
      // PHASE 1: Request Eligibility & Withdrawn Check
      // -----------------------------------------------------------------------
      if (row.status === "WITHDRAWN" || op.status === "WITHDRAWN" || row.status === "CANCELLED" || op.status === "CANCELED") {
        throw new PlanChangeExecutionError(409, "Plan change request has been withdrawn; execution aborted");
      }
      if (row.status === "REJECTED") {
        throw new PlanChangeExecutionError(409, "Plan change request has been rejected; execution aborted");
      }
      if (row.status === "FAILED" || op.status === "FAILED") {
        throw new PlanChangeExecutionError(409, "Plan change request or payment operation has failed; fresh authorization is required");
      }
      if (row.cancelAtPeriodEnd) {
        throw new PlanChangeExecutionError(409, "Subscription is scheduled for cancellation; execution aborted");
      }

      const ELIGIBLE_REQUEST_STATES = new Set([
        "APPROVED",
        "AUTHORIZATION_PENDING",
        "PAYMENT_PENDING",
        "PAYMENT_VERIFIED",
        "PROVIDER_UPDATE_PENDING",
        "PROVIDER_CONFIRMED",
        "RECONCILIATION_REQUIRED",
      ]);
      if (!ELIGIBLE_REQUEST_STATES.has(row.status)) {
        throw new PlanChangeExecutionError(409, `Plan change request is in ineligible status ${row.status}`);
      }

      // Cross-check operation fields with request, subscription and approved target
      if (
        op.organizationId !== row.organizationId ||
        op.subscriptionId !== row.subscriptionId ||
        op.planPriceId !== row.toPlanPriceId ||
        op.amountMinor !== row.toAmountMinor ||
        op.currency.toUpperCase() !== row.toCurrency.toUpperCase()
      ) {
        throw new PlanChangeExecutionError(409, "Payment operation does not match current plan change request attributes");
      }
      if (op.paymentId && op.paymentId !== input.payment.paymentId) {
        throw new PlanChangeExecutionError(409, "Payment operation is already bound to a different payment identifier");
      }

      // -----------------------------------------------------------------------
      // PHASE 2a: Operation state eligibility (before provider fetch)
      // NOTE: We do NOT terminally expire here. If expiresAt has passed but
      // payment capture may have occurred within the window, we must fetch
      // authoritative provider evidence first (see expiry logic below).
      // -----------------------------------------------------------------------
      const ELIGIBLE_OP_STATES = new Set([
        "AUTHORIZATION_PENDING",
        "PAYMENT_VERIFIED",
        "PROVIDER_UPDATE_PENDING",
        "PROVIDER_CONFIRMED",
        "RECONCILIATION_REQUIRED",
        "EXPIRED",
      ]);
      if (op.status === "FAILED" || op.status === "CANCELED") {
        throw new PlanChangeExecutionError(409, `Payment operation is in terminal state ${op.status}; fresh authorization is required`);
      }
      if (!ELIGIBLE_OP_STATES.has(op.status)) {
        throw new PlanChangeExecutionError(409, `Payment operation is in ineligible state ${op.status}`);
      }

      // Authoritative check with Razorpay / provider adapter
      // We fetch BEFORE making expiry decisions so we can evaluate capture timing
      let providerPayment: RazorpayPayment;
      try {
        providerPayment = await provider.fetchPayment(input.payment.paymentId);
      } catch (fetchErr) {
        const expiry = (await readExpiryAtDatabaseTime())[0];
        if (op.status === "EXPIRED" || expiry?.isExpired) {
          throw new PlanChangeExecutionError(409, "Payment operation has expired; fresh authorization is required");
        }
        const msg = fetchErr instanceof Error ? fetchErr.message : "payment not found";
        const isTimeout = msg.includes("timed out") || msg.includes("timeout") || msg.includes("AbortError");
        throw new PlanChangeExecutionError(isTimeout ? 504 : 409, `Payment verification failed with provider: ${msg}`);
      }

      // Re-evaluate expiry after the asynchronous provider lookup using the DB
      // clock and explicitly interpret the legacy TIMESTAMP field as UTC.
      const paymentTiming = (await readExpiryAtDatabaseTime())[0];

      if (!providerPayment || providerPayment.status !== "captured") {
        // Not captured — if operation is or should be expired, mark it so
        if (op.status === "EXPIRED" || paymentTiming?.isExpired) {
          await tx.$executeRaw`UPDATE plan_change_payment_operations SET status = 'EXPIRED', "updatedAt" = CURRENT_TIMESTAMP WHERE id = ${op.id}`;
          return { operationExpired: true as const };
        }
        throw new PlanChangeExecutionError(409, `Payment is not in captured status (current provider status: ${providerPayment?.status ?? "unknown"})`);
      }

      // Zero-tolerance on refunds or reversals
      if (providerPayment.refund_status != null || (providerPayment.amount_refunded != null && providerPayment.amount_refunded > 0)) {
        throw new PlanChangeExecutionError(409, "Payment has been refunded or reversed; cannot be used for plan change");
      }

      // -----------------------------------------------------------------------
      // PHASE 2a: Validate order, amount, currency, signature & duplicates BEFORE timing
      // -----------------------------------------------------------------------

      // Amount & currency verification against server-owned operation
      if (providerPayment.amount !== op.amountMinor || providerPayment.currency.toUpperCase() !== op.currency.toUpperCase()) {
        await tx.$executeRaw`
          UPDATE plan_change_payment_operations SET status = 'FAILED', "failureReason" = 'Payment amount/currency mismatch', "updatedAt" = CURRENT_TIMESTAMP WHERE id = ${op.id}
        `;
        await tx.$executeRaw`
          UPDATE subscription_plan_change_requests SET status = 'FAILED', "updatedAt" = CURRENT_TIMESTAMP WHERE id = ${row.id}
        `;
        return { amountMismatch: true as const };
      }

      // Provider order or subscription association verification against server-owned operation
      if (op.providerOrderId) {
        if (!providerPayment.order_id || providerPayment.order_id !== op.providerOrderId) {
          throw new PlanChangeExecutionError(409, "Captured payment belongs to another order or is not bound to this operation");
        }
      } else if (op.providerSubscriptionId) {
        if (!providerPayment.subscription_id || providerPayment.subscription_id !== op.providerSubscriptionId) {
          throw new PlanChangeExecutionError(409, "Captured payment belongs to another subscription or is not bound to this operation");
        }
      }

      // Mandatory checkout signature verification when using checkout confirmation
      if (source === "CHECKOUT_SIGNATURE") {
        if (!keySecret) {
          throw new PlanChangeExecutionError(503, "Payment provider credentials are missing; verification cannot proceed");
        }
        if (!input.payment.signature || !input.payment.signature.trim()) {
          throw new PlanChangeExecutionError(400, "Checkout signature is required for payment confirmation");
        }
        let validSig = false;
        if (op.providerOrderId) {
          validSig = verifyOrderSignature({
            orderId: op.providerOrderId,
            paymentId: input.payment.paymentId,
            signature: input.payment.signature,
            keySecret,
          });
        } else if (op.providerSubscriptionId) {
          validSig = verifyCheckoutSignature({
            subscriptionId: op.providerSubscriptionId,
            paymentId: input.payment.paymentId,
            signature: input.payment.signature,
            keySecret,
          });
        }
        if (!validSig) {
          throw new PlanChangeExecutionError(400, "Payment signature verification failed");
        }
      }

      // Cross-tenant and duplicate payment check on payment_transactions
      const existingTxRows = await tx.$queryRaw<Array<{ id: string; organizationId: string; subscriptionId: string; idempotencyKey: string }>>`
        SELECT id, "organizationId", "subscriptionId", "idempotencyKey"
        FROM payment_transactions
        WHERE "razorpayPaymentId" = ${input.payment.paymentId}
        LIMIT 2
      `;
      const existingTx = existingTxRows[0];
      if (existingTx) {
        if (existingTx.organizationId !== input.organizationId) {
          throw new PlanChangeExecutionError(409, "Payment transaction belongs to another organization");
        }
        if (existingTx.idempotencyKey !== `plan-change-pay-${op.id}`) {
          throw new PlanChangeExecutionError(409, "Payment transaction has already been applied to another request");
        }
      }

      // Check duplicate on plan_change_payment_operations
      const existingOpRows = await tx.$queryRaw<Array<{ id: string; organizationId: string }>>`
        SELECT id, "organizationId"
        FROM plan_change_payment_operations
        WHERE "paymentId" = ${input.payment.paymentId} AND id != ${op.id}
        LIMIT 1
      `;
      if (existingOpRows.length > 0) {
        throw new PlanChangeExecutionError(409, "Payment has already been consumed by another plan change operation");
      }

      // -----------------------------------------------------------------------
      // PHASE 2b: Enforce Single Trusted Payment Evidence Validation
      // -----------------------------------------------------------------------
      let paymentOutcome: PlanChangePaymentValidationOutcome;
      try {
        paymentOutcome = validatePaymentEvidence(
          {
            organizationId: input.organizationId,
            subscriptionOrganizationId: row.organizationId,
            requestId: row.id,
            requestStatus: row.status,
            operationId: op.id,
            operationStatus: op.status,
            operationExpiresAt: paymentTiming?.expiresAtUtc ?? op.expiresAt,
            isExpired: paymentTiming?.isExpired ?? true,
            evaluationTime: paymentTiming?.evaluationTime,
            captureProvenAt: op.captureProvenAt,
            captureEvidenceSource: op.captureEvidenceSource,
            subscriptionId: row.subscriptionId,
            subscriptionStatus: row.subscriptionStatus,
            razorpaySubscriptionId: row.razorpaySubscriptionId,
            toPlanPriceId: row.toPlanPriceId,
            toPlanCode: row.toPlanCode,
            toInterval: row.toInterval as any,
            toAmountMinor: row.toAmountMinor,
            toCurrency: row.toCurrency,
            toRazorpayPlanId: row.toRazorpayPlanId,
            destinationPriceApproved: row.destinationApproved,
            providerOrderId: op.providerOrderId,
            providerSubscriptionId: op.providerSubscriptionId,
            paymentId: input.payment.paymentId,
            signature: input.payment.signature,
            keySecret,
            source,
          },
          providerPayment,
        );
      } catch (valErr) {
        if (
          valErr instanceof PlanChangeExecutionError &&
          valErr.statusCode === 409 &&
          valErr.message.includes("capture timestamp is unavailable")
        ) {
          // Captured payment with unknown capture timestamp on expired authorization.
          // Fail closed to RECONCILIATION_REQUIRED: do not activate entitlements, but preserve payment reference!
          await tx.$executeRaw`
            UPDATE plan_change_payment_operations
            SET status = 'RECONCILIATION_REQUIRED',
                "paymentId" = ${input.payment.paymentId},
                "providerSignature" = ${input.payment.signature ?? null},
                "failureReason" = ${valErr.message},
                "updatedAt" = CURRENT_TIMESTAMP
            WHERE id = ${op.id}
          `;
          await tx.$executeRaw`
            UPDATE subscription_plan_change_requests
            SET status = 'RECONCILIATION_REQUIRED', "updatedAt" = CURRENT_TIMESTAMP
            WHERE id = ${row.id}
          `;
          await tx.$executeRaw`
            INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
            VALUES (${randomUUID()}, ${input.organizationId}, ${input.actorUserId}, 'PlanChange.ReconciliationRequired',
              'SubscriptionPlanChangeRequest', ${row.id},
              ${JSON.stringify({
                reason: valErr.message,
                operationId: op.id,
                paymentId: input.payment.paymentId,
                orderId: op.providerOrderId,
                amount: providerPayment.amount,
                currency: providerPayment.currency,
              })}::jsonb,
              CURRENT_TIMESTAMP)
          `;
          return { reconciliationRequired: true as const };
        }
        throw valErr;
      }

      // -----------------------------------------------------------------------
      // PHASE 4: Missing Provider Capability Must Fail Closed
      // -----------------------------------------------------------------------
      const missingCapability = !row.razorpaySubscriptionId || !row.toRazorpayPlanId || !provider.updateSubscription;
      if (missingCapability) {
        await tx.$executeRaw`
          UPDATE plan_change_payment_operations
          SET status = 'RECONCILIATION_REQUIRED', "paymentId" = ${input.payment.paymentId},
              "failureReason" = 'Missing provider subscription update capability or provider plan identifier',
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${op.id}
        `;
        await tx.$executeRaw`
          UPDATE subscription_plan_change_requests
          SET status = 'RECONCILIATION_REQUIRED', "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${row.id}
        `;
        await tx.$executeRaw`
          INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
          VALUES (${randomUUID()}, ${input.organizationId}, ${input.actorUserId}, 'PlanChange.MissingProviderCapability',
            'SubscriptionPlanChangeRequest', ${row.id},
            ${JSON.stringify({ reason: "Missing provider subscription update capability or plan identifier", operationId: op.id, paymentId: input.payment.paymentId })}::jsonb,
            CURRENT_TIMESTAMP)
        `;
        return {
          failClosed: true as const,
          reason: "Payment provider does not support subscription updates or provider plan identifier is missing",
        };
      }

      // If already PROVIDER_CONFIRMED, retain that status
      const alreadyConfirmed = op.status === "PROVIDER_CONFIRMED";
      const checkoutLeaseToken = randomUUID();
      const checkoutLeaseExpiresAt = new Date(Date.now() + 60_000);
      const checkoutLeaseGeneration = op.fencingGeneration + 1;

      // Atomically acquire a new fenced checkout lease before intent or any
      // provider operation. A concurrent confirmation must observe this lease
      // and cannot replace the token while it is live.
      const claimed = await tx.$executeRaw`
        UPDATE plan_change_payment_operations
        SET status = ${alreadyConfirmed ? "PROVIDER_CONFIRMED" : "PROVIDER_UPDATE_PENDING"},
            "paymentId" = ${input.payment.paymentId},
            "providerSignature" = ${input.payment.signature ?? null},
            "leaseToken" = ${checkoutLeaseToken},
            "leaseExpiresAt" = ${checkoutLeaseExpiresAt},
            "fencingGeneration" = "fencingGeneration" + 1,
            "captureProvenAt" = COALESCE("captureProvenAt", ${paymentOutcome.captureProvenAt}),
            "captureEvidenceSource" = COALESCE("captureEvidenceSource", ${paymentOutcome.captureEvidenceSource}),
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${op.id}
          AND "fencingGeneration" = ${op.fencingGeneration}
          AND status = ${op.status}
          AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= clock_timestamp())
      `;
      if (claimed !== 1) {
        throw new PlanChangeExecutionError(409, "Payment confirmation lease could not be acquired");
      }
      if (!alreadyConfirmed) {
        const requestClaimed = await tx.$executeRaw`
          UPDATE subscription_plan_change_requests
          SET status = 'PROVIDER_UPDATE_PENDING', "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${row.id}
            AND "organizationId" = ${input.organizationId}
            AND "subscriptionId" = ${row.subscriptionId}
            AND status = ${row.status}
        `;
        if (requestClaimed !== 1) {
          throw new PlanChangeExecutionError(409, "Plan change request changed before confirmation lease was acquired");
        }
      }

      return {
        row: row!,
        op: op!,
        alreadyConfirmed,
        providerPayment,
        checkoutLeaseToken,
        checkoutLeaseGeneration,
      };
        }));
      } catch (error) {
        if (isRetryableTransactionConflict(error)) {
          throw new PlanChangeExecutionError(409, "Payment verification is already being processed; refresh status after reconciliation");
        }
        throw error;
      }
    })();

    if ("replayed" in tx1Result && tx1Result.replayed) {
      return tx1Result;
    }

    if ("failClosed" in tx1Result && tx1Result.failClosed) {
      throw new PlanChangeExecutionError(502, tx1Result.reason);
    }

    if ("operationExpired" in tx1Result && tx1Result.operationExpired) {
      throw new PlanChangeExecutionError(409, "Payment operation has expired; fresh authorization is required");
    }

    if ("reconciliationRequired" in tx1Result && tx1Result.reconciliationRequired) {
      // Payment captured but authorization window expired without capture timestamp evidence.
      // The operation has been transitioned to RECONCILIATION_REQUIRED. The Buyer should be
      // shown a pending verification state, not a failure, and should not retry payment.
      throw new PlanChangeExecutionError(
        409,
        "Payment captured but authorization window expired and capture timestamp unavailable; operation marked RECONCILIATION_REQUIRED for background verification"
      );
    }

    if ("amountMismatch" in tx1Result && tx1Result.amountMismatch) {
      throw new PlanChangeExecutionError(409, "Captured payment amount or currency does not match destination plan price");
    }

    if (!("row" in tx1Result) || !("op" in tx1Result) || !tx1Result.row || !tx1Result.op) {
      throw new PlanChangeExecutionError(500, "Unexpected execution state");
    }

    const row = tx1Result.row!;
    const op = tx1Result.op!;
    const alreadyConfirmed = tx1Result.alreadyConfirmed;
    const providerPayment = tx1Result.providerPayment;
    const rzpSubId = row.razorpaySubscriptionId!;
    const toRzpPlanId = row.toRazorpayPlanId!;

    // =========================================================================
    // EXTERNAL STEP: Provider Subscription Update (Outside DB Transaction)
    // =========================================================================
    let updatedSnapshot: RazorpaySubscriptionSnapshot | undefined;

    if (alreadyConfirmed) {
      if (provider.fetchSubscription) {
        try {
          updatedSnapshot = await provider.fetchSubscription(rzpSubId);
        } catch {
          // ignore snapshot fetch failure on replayed confirmation
        }
      }
    } else {
      // Step: Provider pre-read before mutation to verify remote state and avoid duplicate mutation
      if (provider.fetchSubscription) {
        let preRead: RazorpaySubscriptionSnapshot;
        try {
          preRead = await provider.fetchSubscription(rzpSubId);
        } catch (fetchErr) {
          const reason = fetchErr instanceof Error ? fetchErr.message : "Provider subscription pre-read failed";
          await this.markReconciliationRequired(
            op.id, row.id, input.organizationId, input.actorUserId, reason,
            tx1Result.checkoutLeaseToken, tx1Result.checkoutLeaseGeneration,
          );
          throw new PlanChangeExecutionError(502, `Provider subscription pre-read failed before mutation: ${reason}`);
        }

        const preReadPlanId = (preRead as any).planId ?? preRead.planId;
        if (preReadPlanId === toRzpPlanId) {
          // Already on destination plan (e.g. from prior completed mutation) — do not re-mutate
          updatedSnapshot = preRead;
        } else if (row.fromRazorpayPlanId && preReadPlanId !== row.fromRazorpayPlanId) {
          const reason = `Remote subscription plan (${preReadPlanId}) matches neither expected source (${row.fromRazorpayPlanId}) nor destination (${toRzpPlanId})`;
          await this.markReconciliationRequired(
            op.id, row.id, input.organizationId, input.actorUserId, reason,
            tx1Result.checkoutLeaseToken, tx1Result.checkoutLeaseGeneration,
          );
          throw new PlanChangeExecutionError(502, reason);
        } else if (op.mutationDispatchedAt != null) {
          const reason = "Ambiguous in-flight provider mutation: prior mutation was dispatched but remote subscription still on source plan; duplicate mutation blocked";
          await this.markReconciliationRequired(
            op.id, row.id, input.organizationId, input.actorUserId, reason,
            tx1Result.checkoutLeaseToken, tx1Result.checkoutLeaseGeneration,
          );
          throw new PlanChangeExecutionError(502, reason);
        }
      }

      if (!updatedSnapshot) {
        if (op.mutationDispatchedAt != null) {
          const reason = "Provider mutation was previously dispatched without authoritative destination confirmation; duplicate dispatch blocked";
          await this.markReconciliationRequired(
            op.id, row.id, input.organizationId, input.actorUserId, reason,
            tx1Result.checkoutLeaseToken, tx1Result.checkoutLeaseGeneration,
          );
          throw new PlanChangeExecutionError(502, reason);
        }
        const dispatchUpdated = await prisma.$executeRaw`
          UPDATE plan_change_payment_operations
          SET "mutationDispatchedAt" = CURRENT_TIMESTAMP,
              "failureReason" = 'MUTATION_DISPATCHED',
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${op.id}
            AND "leaseToken" = ${tx1Result.checkoutLeaseToken}
            AND "fencingGeneration" = ${tx1Result.checkoutLeaseGeneration}
            AND "leaseExpiresAt" > clock_timestamp()
            AND status = 'PROVIDER_UPDATE_PENDING'
            AND "mutationDispatchedAt" IS NULL
        `;
        if (dispatchUpdated !== 1) {
          throw new PlanChangeExecutionError(409, "Confirmation lease lost or mutation was already dispatched");
        }
        try {
          updatedSnapshot = await provider.updateSubscription!(rzpSubId, {
            planId: toRzpPlanId,
            scheduleChangeAt: "now",
          });
      } catch (providerErr) {
        // Timeout or network error recovery: check if provider already applied the update
        let recovered = false;
        if (provider.fetchSubscription) {
          try {
            const fetched = await provider.fetchSubscription(rzpSubId);
            if (fetched && (fetched as any).planId === toRzpPlanId) {
              updatedSnapshot = fetched;
              recovered = true;
            }
          } catch {
            // ignore fetch error
          }
        }

        if (!recovered) {
          const reason = providerErr instanceof Error ? providerErr.message : "Provider subscription update call failed";
          // Persist RECONCILIATION_REQUIRED in committed transaction
          await this.markReconciliationRequired(
            op.id, row.id, input.organizationId, input.actorUserId,
            reason, tx1Result.checkoutLeaseToken, tx1Result.checkoutLeaseGeneration,
          );
          throw new PlanChangeExecutionError(
            502,
            `Provider subscription update failed: ${reason}; existing plan preserved and operation marked for reconciliation`
          );
        }
      }
    }

      // =======================================================================
      // TRANSACTION 2: Durable Provider Confirmation Marker
      // =======================================================================
      await withPlanChangeTransactionRetry(() => prisma.$transaction(async (tx) => {
        if (this.testHooks?.failTransaction2Commit) {
          throw new Error("INJECTED_TRANSACTION_2_COMMIT_FAILURE");
        }
        if (tx1Result.checkoutLeaseToken) {
          const count = await tx.$executeRaw`
            UPDATE plan_change_payment_operations
            SET status = 'PROVIDER_CONFIRMED', "updatedAt" = CURRENT_TIMESTAMP
            WHERE id = ${op.id}
              AND "leaseToken" = ${tx1Result.checkoutLeaseToken}
              AND "fencingGeneration" = ${tx1Result.checkoutLeaseGeneration}
              AND "leaseExpiresAt" > clock_timestamp()
              AND status = 'PROVIDER_UPDATE_PENDING'
          `;
          if (count !== 1) {
            throw new PlanChangeExecutionError(409, "Confirmation lease lost before recording provider confirmation");
          }
        }
        const requestConfirmed = await tx.$executeRaw`
          UPDATE subscription_plan_change_requests
          SET status = 'PROVIDER_CONFIRMED', "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${row.id}
            AND "organizationId" = ${input.organizationId}
            AND "subscriptionId" = ${row.subscriptionId}
            AND status = 'PROVIDER_UPDATE_PENDING'
        `;
        if (requestConfirmed !== 1) {
          throw new PlanChangeExecutionError(409, "Plan change request changed before provider confirmation was recorded");
        }
      }));
    }

    // =========================================================================
    // PHASE 5: Provider Snapshot Verification & Trusted Evidence Validation
    // =========================================================================
    if (!updatedSnapshot) {
      await this.markReconciliationRequired(
        op.id, row.id, input.organizationId, input.actorUserId, "Provider subscription snapshot missing after update",
        tx1Result.checkoutLeaseToken, tx1Result.checkoutLeaseGeneration,
      );
      throw new PlanChangeExecutionError(502, "Provider subscription snapshot is unavailable; marked for reconciliation");
    }

    let subscriptionOutcome: ReturnType<typeof validateSubscriptionEvidence>;
    try {
      subscriptionOutcome = validateSubscriptionEvidence(
        {
          organizationId: input.organizationId,
          subscriptionOrganizationId: row.organizationId,
          requestId: row.id,
          requestStatus: row.status,
          operationId: op.id,
          operationStatus: op.status,
          operationExpiresAt: op.expiresAt,
          subscriptionId: row.subscriptionId,
          subscriptionStatus: row.subscriptionStatus,
          razorpaySubscriptionId: rzpSubId,
          toPlanPriceId: row.toPlanPriceId,
          toPlanCode: row.toPlanCode,
          toInterval: row.toInterval,
          toAmountMinor: row.toAmountMinor,
          toCurrency: row.toCurrency,
          toRazorpayPlanId: toRzpPlanId,
          destinationPriceApproved: row.destinationApproved,
          providerOrderId: op.providerOrderId,
          providerSubscriptionId: op.providerSubscriptionId,
          paymentId: input.payment.paymentId,
          signature: input.payment.signature,
          keySecret,
          source,
        },
        updatedSnapshot,
      );
    } catch (validationErr) {
      const reason = validationErr instanceof Error ? validationErr.message : "Evidence validation failed";
      await this.markReconciliationRequired(
        op.id, row.id, input.organizationId, input.actorUserId, reason,
        tx1Result.checkoutLeaseToken, tx1Result.checkoutLeaseGeneration,
      );
      throw new PlanChangeExecutionError(502, `Payment or provider snapshot verification failed; marked for reconciliation: ${reason}`);
    }

    const { authoritativePeriodStart, authoritativePeriodEnd } = subscriptionOutcome;

    // =========================================================================
    // TRANSACTION 3: Entitlement Activation, History, and Completion
    // =========================================================================
    const now = new Date();

    await withPlanChangeTransactionRetry(() => prisma.$transaction(async (tx) => {
      if (this.testHooks?.failTransaction3) {
        throw new Error("INJECTED_TRANSACTION_3_FAILURE");
      }
      // Concurrency lock on the organization
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan-change-execution:${input.organizationId}`}))`;

      const ownedOperation = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM plan_change_payment_operations
        WHERE id = ${op.id}
          AND "organizationId" = ${input.organizationId}
          AND "planChangeRequestId" = ${row.id}
          AND "subscriptionId" = ${row.subscriptionId}
          AND "paymentId" = ${input.payment.paymentId}
          AND "leaseToken" = ${tx1Result.checkoutLeaseToken}
          AND "fencingGeneration" = ${tx1Result.checkoutLeaseGeneration}
          AND "leaseExpiresAt" > clock_timestamp()
          AND status = 'PROVIDER_CONFIRMED'
        FOR UPDATE
      `;
      if (ownedOperation.length !== 1) {
        throw new PlanChangeExecutionError(409, "Confirmation lease lost before entitlement activation");
      }

      const eligibleRequest = await tx.$queryRaw<Array<{ id: string; cancelAtPeriodEnd: boolean }>>`
        SELECT request.id, subscription."cancelAtPeriodEnd"
        FROM subscription_plan_change_requests request
        JOIN organization_subscriptions subscription ON subscription.id = request."subscriptionId"
        WHERE request.id = ${row.id}
          AND request."organizationId" = ${input.organizationId}
          AND request."subscriptionId" = ${row.subscriptionId}
          AND request.status = 'PROVIDER_CONFIRMED'
        FOR UPDATE OF request, subscription
      `;
      if (eligibleRequest.length !== 1 || eligibleRequest[0]!.cancelAtPeriodEnd) {
        throw new PlanChangeExecutionError(409, "Plan change request is no longer eligible for entitlement activation");
      }

      // Record captured payment transaction
      const paymentInserted = await tx.$executeRaw`
        INSERT INTO payment_transactions
          (id, "organizationId", "subscriptionId", "idempotencyKey", "razorpayPaymentId", "amountMinor", currency, status, "createdAt", "updatedAt")
        VALUES
          (${randomUUID()}, ${input.organizationId}, ${row.subscriptionId},
           ${`plan-change-pay-${op.id}`}, ${input.payment.paymentId},
           ${row.toAmountMinor}, ${row.toCurrency}, 'SUCCEEDED'::"BillingPaymentStatus",
           ${now}, ${now})
        ON CONFLICT ("organizationId", "idempotencyKey") DO NOTHING
      `;
      if (paymentInserted !== 1) {
        throw new PlanChangeExecutionError(409, "Captured payment was already consumed; entitlement activation was not repeated");
      }

      // Update subscription to destination plan price and period
      const subscriptionUpdated = await tx.$executeRaw`
        UPDATE organization_subscriptions
        SET "planPriceId" = ${row.toPlanPriceId},
            status = 'ACTIVE'::"BillingSubscriptionStatus",
            "currentPeriodStart" = ${authoritativePeriodStart},
            "currentPeriodEnd" = ${authoritativePeriodEnd},
            "updatedAt" = ${now}
        WHERE id = ${row.subscriptionId} AND "organizationId" = ${input.organizationId}
          AND "planPriceId" = ${row.fromPlanPriceId}
      `;
      if (subscriptionUpdated !== 1) {
        throw new PlanChangeExecutionError(409, "Subscription changed before plan-change entitlement activation");
      }

      // Update organization base planId for consistency
      const organizationUpdated = await tx.$executeRaw`
        UPDATE organizations
        SET "planId" = ${row.toPlanId}, "updatedAt" = ${now}
        WHERE id = ${input.organizationId}
      `;
      if (organizationUpdated !== 1) {
        throw new PlanChangeExecutionError(409, "Organization could not be updated for plan-change activation");
      }

      // Record immutable subscription history
      await tx.$executeRaw`
        INSERT INTO subscription_history
          (id, "subscriptionId", "idempotencyKey", "fromStatus", "toStatus", source, reason, metadata, "occurredAt")
        VALUES
          (${randomUUID()}, ${row.subscriptionId}, ${`plan-change-exec-${op.id}`},
           'ACTIVE'::"BillingSubscriptionStatus", 'ACTIVE'::"BillingSubscriptionStatus",
           'PLAN_CHANGE_UPGRADE', 'Plan upgrade executed successfully upon verified payment and provider confirmation',
           ${JSON.stringify({
             requestId: row.id,
             operationId: op.id,
             fromPlanPriceId: row.fromPlanPriceId,
             toPlanPriceId: row.toPlanPriceId,
             planCode: row.toPlanCode,
             interval: row.toInterval,
             paymentId: input.payment.paymentId,
             providerOrderId: op.providerOrderId,
             periodStart: authoritativePeriodStart.toISOString(),
             periodEnd: authoritativePeriodEnd.toISOString(),
           })}::jsonb,
           ${now})
        ON CONFLICT ("subscriptionId", "idempotencyKey") DO NOTHING
      `;

      // Mark operation and request COMPLETED
      if (tx1Result.checkoutLeaseToken) {
        const count = await tx.$executeRaw`
          UPDATE plan_change_payment_operations
          SET status = 'COMPLETED', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = ${now}
          WHERE id = ${op.id}
            AND "organizationId" = ${input.organizationId}
            AND "planChangeRequestId" = ${row.id}
            AND "subscriptionId" = ${row.subscriptionId}
            AND "paymentId" = ${input.payment.paymentId}
            AND "leaseToken" = ${tx1Result.checkoutLeaseToken}
            AND "fencingGeneration" = ${tx1Result.checkoutLeaseGeneration}
            AND "leaseExpiresAt" > clock_timestamp()
            AND status = 'PROVIDER_CONFIRMED'
        `;
        if (count !== 1) {
          throw new PlanChangeExecutionError(409, "Confirmation lease lost before finalizing operation completion");
        }
      }

      const requestCompleted = await tx.$executeRaw`
        UPDATE subscription_plan_change_requests
        SET status = 'COMPLETED', "updatedAt" = ${now}
        WHERE id = ${row.id}
          AND "organizationId" = ${input.organizationId}
          AND "subscriptionId" = ${row.subscriptionId}
          AND status = 'PROVIDER_CONFIRMED'
      `;
      if (requestCompleted !== 1) {
        throw new PlanChangeExecutionError(409, "Plan change request changed before completion");
      }

      // Audit log
      await tx.$executeRaw`
        INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
        VALUES (${randomUUID()}, ${input.organizationId}, ${input.actorUserId}, 'PlanChange.Executed',
          'SubscriptionPlanChangeRequest', ${row.id},
          ${JSON.stringify({
            status: "COMPLETED",
            operationId: op.id,
            newPlanCode: row.toPlanCode,
            newInterval: row.toInterval,
            paymentId: input.payment.paymentId,
            effectiveFrom: authoritativePeriodStart.toISOString(),
            effectiveUntil: authoritativePeriodEnd.toISOString(),
          })}::jsonb,
          ${now})
      `;
    }));

    return {
      id: row.id,
      operationId: op.id,
      status: "COMPLETED" as PlanChangeLifecycleStatus,
      lifecycleStatus: "EXECUTED",
      replayed: false,
      providerUpdated: true,
      entitlementChanged: true,
      newPlanCode: row.toPlanCode,
      newInterval: row.toInterval,
      effectiveFrom: authoritativePeriodStart,
      effectiveUntil: authoritativePeriodEnd,
    };
  }

  private async markReconciliationRequired(
    operationId: string,
    requestId: string,
    organizationId: string,
    actorUserId: string,
    reason: string,
    leaseToken: string,
    fencingGeneration: number,
  ) {
    await withPlanChangeTransactionRetry(() => prisma.$transaction(async (tx) => {
      const operationUpdated = await tx.$executeRaw`
        UPDATE plan_change_payment_operations
        SET status = 'RECONCILIATION_REQUIRED', "failureReason" = ${reason}, "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${operationId}
          AND "organizationId" = ${organizationId}
          AND "planChangeRequestId" = ${requestId}
          AND "leaseToken" = ${leaseToken}
          AND "fencingGeneration" = ${fencingGeneration}
          AND "leaseExpiresAt" > clock_timestamp()
          AND status IN ('PROVIDER_UPDATE_PENDING', 'PROVIDER_CONFIRMED', 'RECONCILIATION_REQUIRED')
      `;
      if (operationUpdated !== 1) {
        throw new PlanChangeExecutionError(409, "Confirmation lease lost; stale owner cannot change reconciliation state");
      }
      const requestUpdated = await tx.$executeRaw`
        UPDATE subscription_plan_change_requests
        SET status = 'RECONCILIATION_REQUIRED', "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${requestId}
          AND "organizationId" = ${organizationId}
          AND status IN ('PROVIDER_UPDATE_PENDING', 'PROVIDER_CONFIRMED', 'RECONCILIATION_REQUIRED')
      `;
      if (requestUpdated !== 1) {
        throw new PlanChangeExecutionError(409, "Plan change request changed; stale owner cannot update reconciliation state");
      }
      await tx.$executeRaw`
        INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
        VALUES (${randomUUID()}, ${organizationId}, ${actorUserId}, 'PlanChange.ProviderSnapshotVerificationFailed',
          'SubscriptionPlanChangeRequest', ${requestId},
          ${JSON.stringify({ reason, operationId })}::jsonb,
          CURRENT_TIMESTAMP)
      `;
    }));
  }

  /**
   * Execute scheduled downgrades whose paid period has concluded.
   */
  async executeScheduledDowngrades(now = new Date()) {
    if (!isPlanChangeExecutionEnabled()) return { executed: 0 };

    const effectiveTime = now instanceof Date && !isNaN(now.getTime()) ? now : new Date();

    const candidates = await prisma.$queryRaw<Array<{
      requestId: string;
      organizationId: string;
      subscriptionId: string;
      toPlanPriceId: string;
      toPlanId: string;
      toPlanCode: string;
      toInterval: "MONTH" | "YEAR";
      toAmountMinor: number;
      toCurrency: string;
      toRazorpayPlanId: string | null;
      fromRazorpayPlanId: string | null;
      currentPeriodEnd: Date;
      cancelAtPeriodEnd: boolean;
      razorpaySubscriptionId: string | null;
    }>>`
      SELECT request.id AS "requestId", request."organizationId", request."subscriptionId",
        request."toPlanPriceId",
        to_plan.id AS "toPlanId", to_plan.code AS "toPlanCode", to_price.interval::text AS "toInterval",
        to_price."amountMinor" AS "toAmountMinor", to_price.currency AS "toCurrency",
        to_price."razorpayPlanId" AS "toRazorpayPlanId",
        from_price."razorpayPlanId" AS "fromRazorpayPlanId",
        subscription."currentPeriodEnd", subscription."cancelAtPeriodEnd",
        subscription."razorpaySubscriptionId"
      FROM subscription_plan_change_requests request
      JOIN organization_subscriptions subscription ON subscription.id = request."subscriptionId"
      JOIN plan_prices from_price ON from_price.id = request."fromPlanPriceId"
      JOIN plan_prices to_price ON to_price.id = request."toPlanPriceId"
      JOIN plans to_plan ON to_plan.id = to_price."planId"
      WHERE request.status IN ('APPROVED', 'SCHEDULED', 'PROVIDER_UPDATE_PENDING', 'PROVIDER_CONFIRMED', 'RECONCILIATION_REQUIRED')
        AND to_price."amountMinor" < from_price."amountMinor"
        AND (
          request.status IN ('PROVIDER_UPDATE_PENDING', 'PROVIDER_CONFIRMED', 'RECONCILIATION_REQUIRED')
          OR subscription."currentPeriodEnd" <= ${effectiveTime}
          OR subscription."currentPeriodEnd" <= CURRENT_TIMESTAMP
        )
      LIMIT 50
    `;

    const provider = this.provider ?? (() => {
      const cfg = readRazorpayConfig();
      return cfg.enabled ? createConfiguredRazorpayProvider(cfg) : null;
    })();

    let count = 0;
    for (const item of candidates) {
      const leaseToken = randomUUID();
      const leaseDurationSeconds = Number(process.env.PLAN_CHANGE_DOWNGRADE_LEASE_MS ?? 60_000) / 1000 || 60;
      const leaseExpiresAt = new Date(Date.now() + leaseDurationSeconds * 1000);

      // Step 1: Durable lease claim and fencing generation
      const claimResult = await prisma.$transaction(async (tx) => {
        const lockedRows = await tx.$queryRaw<Array<{
          id: string;
          status: string;
          cancelAtPeriodEnd: boolean;
          subscriptionStatus: string;
          fencingGeneration: number;
          mutationDispatchedAt: Date | null;
        }>>`
          SELECT request.id, request.status,
                 subscription."cancelAtPeriodEnd", subscription.status::text AS "subscriptionStatus",
                 request."fencingGeneration", request."mutationDispatchedAt"
          FROM subscription_plan_change_requests request
          JOIN organization_subscriptions subscription ON subscription.id = request."subscriptionId"
          WHERE request.id = ${item.requestId}
          FOR UPDATE OF request, subscription
        `;
        const locked = lockedRows[0];
        if (!locked) return { skip: true as const };

        if (locked.cancelAtPeriodEnd || locked.subscriptionStatus === "CANCELED") {
          await tx.$executeRaw`
            UPDATE subscription_plan_change_requests
            SET status = 'WITHDRAWN', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
            WHERE id = ${item.requestId}
              AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < CURRENT_TIMESTAMP)
          `;
          return { withdrawn: true as const };
        }

        if (!item.razorpaySubscriptionId || !item.toRazorpayPlanId || !provider?.updateSubscription) {
          await tx.$executeRaw`
            UPDATE subscription_plan_change_requests
            SET status = 'RECONCILIATION_REQUIRED', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
            WHERE id = ${item.requestId}
              AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < CURRENT_TIMESTAMP)
          `;
          await tx.$executeRaw`
            INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
            VALUES (${randomUUID()}, ${item.organizationId}, 'system', 'PlanChange.DowngradeProviderCapabilityMissing',
              'SubscriptionPlanChangeRequest', ${item.requestId},
              ${JSON.stringify({ reason: "Missing provider subscription update capability or plan identifier", subscriptionId: item.subscriptionId })}::jsonb,
              CURRENT_TIMESTAMP)
          `;
          return { failClosed: true as const };
        }

        // Atomically claim lease with fencing generation
        const claimCount = await tx.$executeRaw`
          UPDATE subscription_plan_change_requests
          SET "leaseToken" = ${leaseToken},
              "leaseExpiresAt" = ${leaseExpiresAt},
              "fencingGeneration" = "fencingGeneration" + 1,
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${item.requestId}
            AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < CURRENT_TIMESTAMP)
            AND status IN ('APPROVED', 'SCHEDULED', 'PROVIDER_UPDATE_PENDING', 'PROVIDER_CONFIRMED', 'RECONCILIATION_REQUIRED')
        `;

        if (claimCount === 0) {
          return { skip: true as const }; // Leased by another concurrent worker instance
        }

        return {
          proceed: true as const,
          fencingGeneration: locked.fencingGeneration + 1,
          alreadyConfirmed: locked.status === "PROVIDER_CONFIRMED",
          wasAlreadyDispatched: locked.mutationDispatchedAt != null || locked.status === "PROVIDER_UPDATE_PENDING",
        };
      });

      if (!claimResult || !claimResult.proceed) {
        continue;
      }

      const currentFencingGen = claimResult.fencingGeneration;
      const renewLease = async (): Promise<boolean> => {
        try {
          const res = await prisma.$executeRaw`
            UPDATE subscription_plan_change_requests
            SET "leaseExpiresAt" = CURRENT_TIMESTAMP + (${leaseDurationSeconds} * interval '1 second'),
                "updatedAt" = CURRENT_TIMESTAMP
            WHERE id = ${item.requestId} AND "leaseToken" = ${leaseToken}
          `;
          return res > 0;
        } catch {
          return false;
        }
      };

      if (!provider || !provider.updateSubscription) {
        continue;
      }

      // Step 2: Fail-closed provider pre-read and expected source / destination plan validation
      let downgradeSnapshot: RazorpaySubscriptionSnapshot | undefined;

      if (!claimResult.alreadyConfirmed) {
        if (!provider.fetchSubscription) {
          await prisma.$executeRaw`
            UPDATE subscription_plan_change_requests
            SET status = 'RECONCILIATION_REQUIRED', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
            WHERE id = ${item.requestId} AND "leaseToken" = ${leaseToken}
          `;
          continue;
        }

        let preRead: RazorpaySubscriptionSnapshot;
        try {
          preRead = await provider.fetchSubscription(item.razorpaySubscriptionId!);
        } catch (fetchErr) {
          // Provider pre-read failed: FAIL CLOSED. Do not swallow error or proceed to mutate provider.
          const reason = fetchErr instanceof Error ? fetchErr.message : "Provider pre-read failed";
          await prisma.$executeRaw`
            UPDATE subscription_plan_change_requests
            SET status = 'RECONCILIATION_REQUIRED', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
            WHERE id = ${item.requestId} AND "leaseToken" = ${leaseToken}
          `;
          await prisma.$executeRaw`
            INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
            VALUES (${randomUUID()}, ${item.organizationId}, 'system', 'PlanChange.DowngradeProviderPreReadFailed',
              'SubscriptionPlanChangeRequest', ${item.requestId},
              ${JSON.stringify({ reason, subscriptionId: item.subscriptionId })}::jsonb,
              CURRENT_TIMESTAMP)
          `;
          continue;
        }

        const preReadPlanId = (preRead as any).planId ?? preRead.planId;

        if (preReadPlanId === item.toRazorpayPlanId) {
          // Already on destination plan (e.g. previous worker crashed after provider update). 0 duplicate mutations.
          downgradeSnapshot = preRead;
        } else if (preReadPlanId === item.fromRazorpayPlanId) {
          if (claimResult.wasAlreadyDispatched) {
            // An earlier worker had ALREADY entered PROVIDER_UPDATE_PENDING or dispatched the mutation!
            // Because the remote subscription is STILL on the source plan, that earlier mutation may still
            // be executing in-flight across the network, or its effect hasn't propagated yet.
            // A source-plan read alone MUST NOT authorize a second mutation (P0-2 fix).
            // Fail closed to RECONCILIATION_REQUIRED to prevent duplicate mutations.
            await prisma.$executeRaw`
              UPDATE subscription_plan_change_requests
              SET status = 'RECONCILIATION_REQUIRED', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
              WHERE id = ${item.requestId} AND "leaseToken" = ${leaseToken}
            `;
            await prisma.$executeRaw`
              INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
              VALUES (${randomUUID()}, ${item.organizationId}, 'system', 'PlanChange.AmbiguousInFlightMutationBlocked',
                'SubscriptionPlanChangeRequest', ${item.requestId},
                ${JSON.stringify({
                  reason: "Ambiguous in-flight provider mutation: prior worker dispatched mutation but remote plan is still source plan; duplicate mutation blocked",
                  subscriptionId: item.subscriptionId,
                  fencingGeneration: currentFencingGen,
                })}::jsonb,
                CURRENT_TIMESTAMP)
            `;
            continue;
          }

          // On expected source plan. Proceed with guarded provider update outside database transaction.
          const leaseValidBeforeUpdate = await renewLease();
          if (!leaseValidBeforeUpdate) {
            continue; // Lease expired or preempted; abort before external call
          }

          // Maintain lease heartbeat during slow external call unless explicitly disabled (e.g. simulating heartbeat loss/freeze)
          const heartbeatDisabled = process.env.DISABLE_DOWNGRADE_LEASE_HEARTBEAT === "true";
          const heartbeatMs = Math.max(1000, Math.min(10_000, (leaseDurationSeconds * 1000) / 2));
          const heartbeat = heartbeatDisabled
            ? null
            : setInterval(() => {
                renewLease().catch(() => {});
              }, heartbeatMs);

          // Persist mutation dispatch intent before external provider call, fenced by leaseToken
          const dispatchUpdated = await prisma.$executeRaw`
            UPDATE subscription_plan_change_requests
            SET status = 'PROVIDER_UPDATE_PENDING',
                "mutationDispatchedAt" = COALESCE("mutationDispatchedAt", CURRENT_TIMESTAMP),
                "updatedAt" = CURRENT_TIMESTAMP
            WHERE id = ${item.requestId} AND "leaseToken" = ${leaseToken}
          `;

          if (dispatchUpdated === 0) {
            if (heartbeat) clearInterval(heartbeat);
            continue; // Lost lease ownership before intent write; abort before external call
          }

          try {
            downgradeSnapshot = await provider.updateSubscription(item.razorpaySubscriptionId!, {
              planId: item.toRazorpayPlanId!,
              scheduleChangeAt: "cycle_end",
            });
          } catch (downgradeErr) {
            // Check if update actually took effect despite error/timeout
            let recovered = false;
            try {
              const fetched = await provider.fetchSubscription(item.razorpaySubscriptionId!);
              if (fetched && ((fetched as any).planId ?? fetched.planId) === item.toRazorpayPlanId) {
                downgradeSnapshot = fetched;
                recovered = true;
              }
            } catch {
              // ignore fetch failure
            }

            if (!recovered) {
              const reason = downgradeErr instanceof Error ? downgradeErr.message : "Provider downgrade call failed";
              await prisma.$executeRaw`
                UPDATE subscription_plan_change_requests
                SET status = 'RECONCILIATION_REQUIRED', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
                WHERE id = ${item.requestId} AND "leaseToken" = ${leaseToken}
              `;
              await prisma.$executeRaw`
                INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
                VALUES (${randomUUID()}, ${item.organizationId}, 'system', 'PlanChange.DowngradeProviderFailed',
                  'SubscriptionPlanChangeRequest', ${item.requestId},
                  ${JSON.stringify({ reason, subscriptionId: item.subscriptionId })}::jsonb,
                  CURRENT_TIMESTAMP)
              `;
              continue;
            }
          } finally {
            if (heartbeat) clearInterval(heartbeat);
          }
        } else {
          // Unrecognized current provider plan: neither expected source nor destination. FAIL CLOSED.
          await prisma.$executeRaw`
            UPDATE subscription_plan_change_requests
            SET status = 'RECONCILIATION_REQUIRED', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
            WHERE id = ${item.requestId} AND "leaseToken" = ${leaseToken}
          `;
          await prisma.$executeRaw`
            INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
            VALUES (${randomUUID()}, ${item.organizationId}, 'system', 'PlanChange.DowngradeUnexpectedProviderPlan',
              'SubscriptionPlanChangeRequest', ${item.requestId},
              ${JSON.stringify({
                reason: `Provider subscription plan mismatch: expected source ${item.fromRazorpayPlanId} or destination ${item.toRazorpayPlanId}, found ${preReadPlanId}`,
                subscriptionId: item.subscriptionId,
              })}::jsonb,
              CURRENT_TIMESTAMP)
          `;
          continue;
        }
      }

      // Step 3: Record durable provider confirmation marker fenced by leaseToken
      const confirmedUpdated = await prisma.$executeRaw`
        UPDATE subscription_plan_change_requests
        SET status = 'PROVIDER_CONFIRMED', "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${item.requestId} AND "leaseToken" = ${leaseToken}
      `;

      if (confirmedUpdated === 0) {
        continue; // Lost lease before recording provider confirmation
      }

      // Ensure snapshot has current period dates
      if (!downgradeSnapshot?.currentPeriodStart || !downgradeSnapshot?.currentPeriodEnd) {
        if (provider.fetchSubscription) {
          try {
            downgradeSnapshot = await provider.fetchSubscription(item.razorpaySubscriptionId!);
          } catch {
            // ignore fetch failure
          }
        }
      }

      // Verify subscription identity, status, plan and authoritative billing period
      const subIdMatches = downgradeSnapshot?.subscriptionId === item.razorpaySubscriptionId;
      const statusActive = ["active", "authenticated"].includes(downgradeSnapshot?.status?.toLowerCase() ?? "");
      const planMatches = ((downgradeSnapshot as any)?.planId ?? downgradeSnapshot?.planId) === item.toRazorpayPlanId;

      const rawStart = downgradeSnapshot?.currentPeriodStart;
      const rawEnd = downgradeSnapshot?.currentPeriodEnd;
      const startMs = rawStart ? new Date(rawStart).getTime() : NaN;
      const endMs = rawEnd ? new Date(rawEnd).getTime() : NaN;
      const periodValid = !isNaN(startMs) && !isNaN(endMs) && endMs > startMs;

      if (!subIdMatches || !statusActive || !planMatches || !periodValid) {
        await prisma.$executeRaw`
          UPDATE subscription_plan_change_requests
          SET status = 'RECONCILIATION_REQUIRED', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${item.requestId} AND "leaseToken" = ${leaseToken}
        `;
        await prisma.$executeRaw`
          INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
          VALUES (${randomUUID()}, ${item.organizationId}, 'system', 'PlanChange.DowngradeVerificationFailed',
            'SubscriptionPlanChangeRequest', ${item.requestId},
            ${JSON.stringify({
              reason: "Provider snapshot failed validation before local entitlement transition",
              subIdMatches,
              statusActive,
              planMatches,
              periodValid,
              subscriptionId: item.subscriptionId,
            })}::jsonb,
            CURRENT_TIMESTAMP)
        `;
        continue; // Preserve existing entitlement
      }

      const newPeriodStart = new Date(startMs);
      const newPeriodEnd = new Date(endMs);

      // Step 4: Final transaction - fenced by leaseToken and fencingGeneration
      const finalized = await prisma.$transaction(async (tx) => {
        const reqUpdateCount = await tx.$executeRaw`
          UPDATE subscription_plan_change_requests
          SET status = 'COMPLETED', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${item.requestId} AND "leaseToken" = ${leaseToken} AND "fencingGeneration" = ${currentFencingGen}
        `;

        if (reqUpdateCount === 0) {
          throw new PlanChangeExecutionError(409, "Downgrade lease lost before final transaction commit");
        }

        await tx.$executeRaw`
          UPDATE organization_subscriptions
          SET "planPriceId" = ${item.toPlanPriceId},
              status = 'ACTIVE'::"BillingSubscriptionStatus",
              "currentPeriodStart" = ${newPeriodStart},
              "currentPeriodEnd" = ${newPeriodEnd},
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${item.subscriptionId} AND "organizationId" = ${item.organizationId}
        `;

        await tx.$executeRaw`
          UPDATE organizations
          SET "planId" = ${item.toPlanId}, "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${item.organizationId}
        `;

        await tx.$executeRaw`
          INSERT INTO subscription_history
            (id, "subscriptionId", "idempotencyKey", "fromStatus", "toStatus", source, reason, metadata, "occurredAt")
          VALUES
            (${randomUUID()}, ${item.subscriptionId}, ${`plan-change-downgrade-${item.requestId}`},
             'ACTIVE'::"BillingSubscriptionStatus", 'ACTIVE'::"BillingSubscriptionStatus",
             'PLAN_CHANGE_DOWNGRADE', 'Scheduled plan downgrade executed at end of paid period',
             ${JSON.stringify({
               requestId: item.requestId,
               toPlanCode: item.toPlanCode,
               toInterval: item.toInterval,
               toRazorpayPlanId: item.toRazorpayPlanId,
               periodStart: newPeriodStart.toISOString(),
               periodEnd: newPeriodEnd.toISOString(),
             })}::jsonb,
             CURRENT_TIMESTAMP)
          ON CONFLICT ("subscriptionId", "idempotencyKey") DO NOTHING
        `;

        await tx.$executeRaw`
          INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
          VALUES (${randomUUID()}, ${item.organizationId}, 'system', 'PlanChange.Executed',
            'SubscriptionPlanChangeRequest', ${item.requestId},
            ${JSON.stringify({
              status: "COMPLETED",
              type: "DOWNGRADE",
              fromPlanPriceId: item.toPlanPriceId,
              toPlanPriceId: item.toPlanPriceId,
              newPlanCode: item.toPlanCode,
              newInterval: item.toInterval,
            })}::jsonb,
            CURRENT_TIMESTAMP)
        `;

        return true;
      });

      if (finalized) {
        count++;
      }
    }

    return { executed: count };
  }

  /**
   * Cancel or withdraw an active plan change request.
   * Hardened Phase 1 state machine:
   *   - Locks request and operation FOR UPDATE
   *   - Rejects if COMPLETED (409) or REJECTED (409)
   *   - If payment was captured, marks RECONCILIATION_REQUIRED and throws 409
   *   - Otherwise invalidates both to WITHDRAWN
   */
  async cancel(input: { organizationId: string; requestId: string; actorUserId: string; reason?: string }) {
    const txResult = await prisma.$transaction(async (tx) => {
      // Concurrency lock
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan-change-execution:${input.organizationId}`}))`;

      const rows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT id, status FROM subscription_plan_change_requests
        WHERE id = ${input.requestId} AND "organizationId" = ${input.organizationId}
        FOR UPDATE
      `;
      const row = rows[0];
      if (!row) throw new PlanChangeExecutionError(404, "Plan change request not found");
      if (row.status === "COMPLETED") {
        throw new PlanChangeExecutionError(409, "Cannot cancel a plan change request that has already executed");
      }
      if (row.status === "REJECTED") {
        throw new PlanChangeExecutionError(409, "Cannot cancel a rejected plan change request");
      }
      if (row.status === "WITHDRAWN" || row.status === "CANCELLED") {
        return { id: row.id, status: "WITHDRAWN" as PlanChangeLifecycleStatus, replayed: true, withdrawn: true };
      }

      // Check if there is an active payment operation
      const opRows = await tx.$queryRaw<Array<{
        id: string; status: string; paymentId: string | null;
        mutationDispatchedAt: Date | null; hasActiveLease: boolean;
      }>>`
        SELECT id, status, "paymentId", "mutationDispatchedAt",
          ("leaseToken" IS NOT NULL AND "leaseExpiresAt" > clock_timestamp()) AS "hasActiveLease"
        FROM plan_change_payment_operations
        WHERE "planChangeRequestId" = ${row.id} AND "organizationId" = ${input.organizationId}
        ORDER BY "createdAt" DESC
        LIMIT 1
        FOR UPDATE
      `;
      const op = opRows[0];

      // A live confirmer owns the operation until it completes or loses its
      // lease. Withdrawal must not invalidate state while its external call is
      // outstanding; an expired lease with dispatch intent is also ambiguous.
      if (op?.hasActiveLease) return { withdrawalBlocked: true as const };

      // If payment was already captured or verified before withdrawal
      const paymentCaptured = op && isPlanChangeWithdrawalUncertain(op);

      if (paymentCaptured) {
        await tx.$executeRaw`
          UPDATE plan_change_payment_operations
          SET status = 'RECONCILIATION_REQUIRED', "failureReason" = 'Request was withdrawn after payment was captured', "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${op.id}
        `;
        await tx.$executeRaw`
          UPDATE subscription_plan_change_requests
          SET status = 'RECONCILIATION_REQUIRED', "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${row.id}
        `;
        await tx.$executeRaw`
          INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
          VALUES (${randomUUID()}, ${input.organizationId}, ${input.actorUserId}, 'PlanChange.WithdrawalPaymentCaptured',
            'SubscriptionPlanChangeRequest', ${row.id},
            ${JSON.stringify({ reason: input.reason ?? "Withdrawal requested after payment captured", operationId: op.id, paymentId: op.paymentId })}::jsonb,
            CURRENT_TIMESTAMP)
        `;
        return { withdrawalPaymentCaptured: true as const };
      }

      // Otherwise invalidate operation
      if (op && !["COMPLETED", "WITHDRAWN", "CANCELED"].includes(op.status)) {
        await tx.$executeRaw`
          UPDATE plan_change_payment_operations
          SET status = 'WITHDRAWN', "updatedAt" = CURRENT_TIMESTAMP
          WHERE id = ${op.id}
        `;
        await tx.$executeRaw`
          INSERT INTO billing_audit_logs (id, "organizationId", "actorUserId", action, "entityType", "entityId", details, "occurredAt")
          VALUES (${randomUUID()}, ${input.organizationId}, ${input.actorUserId}, 'PlanChange.Cancelled',
            'PlanChangePaymentOperation', ${op.id},
            ${JSON.stringify({ reason: input.reason ?? "Customer or admin withdrawal" })}::jsonb,
            CURRENT_TIMESTAMP)
        `;
      }

      await tx.$executeRaw`
        UPDATE subscription_plan_change_requests
        SET status = 'WITHDRAWN', "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = ${row.id}
      `;

      return { id: row.id, status: "WITHDRAWN" as PlanChangeLifecycleStatus, replayed: false, withdrawn: true };
    });

    if ("withdrawalBlocked" in txResult && txResult.withdrawalBlocked) {
      throw new PlanChangeExecutionError(409, "Plan change payment is being processed; refresh status before withdrawing");
    }
    if ("withdrawalPaymentCaptured" in txResult && txResult.withdrawalPaymentCaptured) {
      throw new PlanChangeExecutionError(409, "Payment or provider outcome is uncertain for this plan change request; reconciliation is required before withdrawal");
    }

    return txResult;
  }
}
