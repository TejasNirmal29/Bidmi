import type { Pool } from "pg";
import type {
  AuthenticatedBillingActor,
  SourcePaymentEvidenceVerifier,
  VerifiedSourcePaymentEvidence,
} from "./upgrade-quote-ledger.service.mts";

export interface SourcePaymentEvidenceRow {
  paymentTransactionId: string;
  organizationId: string;
  subscriptionId: string;
  razorpayPaymentId: string | null;
  amountMinor: number;
  currency: string;
  status: string;
  providerCreatedAt: Date | null;
  providerCapturedAt: Date | null;
  providerPayload: Record<string, unknown> | null;
  razorpaySubscriptionId: string | null;
  razorpayPlanId: string | null;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  alreadyReservedOrConsumed: boolean;
}

// Replacement upgrades obtain a fresh destination mandate. The source rail
// does not have to be a card, but unknown/non-recurring rails remain ineligible.
const replacementEligibleSourceMethods = new Set(["card", "upi", "netbanking"]);

export interface SourcePaymentEvidenceQueryPort {
  findLatestCapturedSubscriptionPayment(input: {
    organizationId: string;
    quoteId: string;
    subscriptionId?: string;
    paymentTransactionId?: string;
  }): Promise<SourcePaymentEvidenceRow | null>;
}

export class PostgresSourcePaymentEvidenceQueryPort implements SourcePaymentEvidenceQueryPort {
  constructor(private readonly pool: Pool) {}

  async findLatestCapturedSubscriptionPayment(input: {
    organizationId: string;
    quoteId: string;
    subscriptionId?: string;
    paymentTransactionId?: string;
  }): Promise<SourcePaymentEvidenceRow | null> {
    const params: unknown[] = [input.organizationId, input.quoteId];
    let filterSql = "";
    if (input.paymentTransactionId) {
      params.push(input.paymentTransactionId);
      filterSql += ` AND p.id = $${params.length}`;
    }
    if (input.subscriptionId) {
      params.push(input.subscriptionId);
      filterSql += ` AND s.id = $${params.length}`;
    }

    const result = await this.pool.query<SourcePaymentEvidenceRow>(
      `SELECT
        p.id AS "paymentTransactionId",
        p."organizationId",
        p."subscriptionId",
        p."razorpayPaymentId",
        p."amountMinor",
        p.currency,
        p.status::text AS status,
        p."providerCreatedAt",
        p."providerCapturedAt",
        p."providerPayload",
        s."razorpaySubscriptionId",
        pp."razorpayPlanId",
        s."currentPeriodStart",
        s."currentPeriodEnd",
        EXISTS (
          SELECT 1
          FROM billing_upgrade_source_attributions a
          JOIN billing_upgrade_credit_reservations r ON r."sourceAttributionId" = a.id
          WHERE a."organizationId" = p."organizationId"
            AND a."paymentTransactionId" = p.id
            AND r.status IN ('RESERVED', 'CONSUMED')
        ) AS "alreadyReservedOrConsumed"
      FROM payment_transactions p
      JOIN organization_subscriptions s ON s.id = p."subscriptionId" AND s."organizationId" = p."organizationId"
      JOIN plan_prices pp ON pp.id = s."planPriceId"
      JOIN billing_upgrade_quotes q ON q.id = $2 AND q."organizationId" = p."organizationId"
        AND q."subscriptionId" = p."subscriptionId"
        AND q."sourcePeriodStart" = s."currentPeriodStart"
        AND q."sourcePeriodEnd" = s."currentPeriodEnd"
      WHERE p."organizationId" = $1
        AND s.status = 'ACTIVE'
        AND p.status = 'SUCCEEDED'
        AND p."razorpayPaymentId" IS NOT NULL
        ${filterSql}
      ORDER BY p."createdAt" DESC
      LIMIT 1`,
      params,
    );
    return result.rows[0] ?? null;
  }
}

/**
 * Resolves authoritative source-payment evidence for an active subscription.
 * Never trusts catalog price alone; requires captured card payment evidence,
 * valid provider period, zero open disputes/full refunds, and no prior
 * credit reservation/consumption.
 */
export class SourcePaymentEvidenceResolver implements SourcePaymentEvidenceVerifier {
  constructor(private readonly queryPort: SourcePaymentEvidenceQueryPort) {}

  async verify(input: {
    actor: AuthenticatedBillingActor;
    quoteId: string;
    paymentTransactionId: string;
    subscriptionId?: string;
  }): Promise<VerifiedSourcePaymentEvidence | null> {
    if (!input.actor.organizationId?.trim() || !input.actor.userId?.trim()) {
      return null;
    }

    const row = await this.queryPort.findLatestCapturedSubscriptionPayment({
      organizationId: input.actor.organizationId,
      quoteId: input.quoteId,
      subscriptionId: input.subscriptionId,
      paymentTransactionId: input.paymentTransactionId,
    });

    if (!row) return null;
    if (row.organizationId !== input.actor.organizationId) return null;
    if (row.status !== "SUCCEEDED" || !row.razorpayPaymentId) return null;
    if (row.alreadyReservedOrConsumed) return null;
    if (!row.currentPeriodStart || !row.currentPeriodEnd || row.currentPeriodEnd <= row.currentPeriodStart ||
        !row.providerCapturedAt || !Number.isFinite(row.providerCapturedAt.getTime())) {
      return null;
    }
    if (row.providerCapturedAt < row.currentPeriodStart || row.providerCapturedAt >= row.currentPeriodEnd) return null;
    if (!Number.isSafeInteger(row.amountMinor) || row.amountMinor <= 0) return null;
    if (row.currency !== "INR") return null;

    const payload = row.providerPayload ?? {};
    if (payload.status !== "captured") return null;
    if (typeof payload.method !== "string" || !replacementEligibleSourceMethods.has(payload.method)) return null;
    if (payload.id !== row.razorpayPaymentId || payload.amount !== row.amountMinor || payload.currency !== row.currency) return null;
    if (!row.razorpaySubscriptionId || typeof payload.subscription_id !== "string" || payload.subscription_id !== row.razorpaySubscriptionId ||
        !row.razorpayPlanId || payload.subscription_plan_id !== row.razorpayPlanId) return null;
    if (typeof payload.subscription_current_start !== "string" || typeof payload.subscription_current_end !== "string" ||
        Date.parse(payload.subscription_current_start) !== row.currentPeriodStart.getTime() ||
        Date.parse(payload.subscription_current_end) !== row.currentPeriodEnd.getTime()) return null;
    if (typeof payload.captured_at !== "string" || !Number.isFinite(Date.parse(payload.captured_at)) ||
        Date.parse(payload.captured_at) !== row.providerCapturedAt.getTime()) return null;
    if (typeof payload.amount_refunded !== "number" || !Number.isSafeInteger(payload.amount_refunded)) return null;
    const amountRefundedMinor = payload.amount_refunded;
    if (amountRefundedMinor < 0 || amountRefundedMinor >= row.amountMinor) {
      return null;
    }
    if (payload.refund_status != null && typeof payload.refund_status !== "string") return null;
    const refundStatusEvidence = typeof payload.refund_status === "string" ? payload.refund_status.toLowerCase() : null;
    if (refundStatusEvidence && !["partial", "full"].includes(refundStatusEvidence)) return null;
    if (refundStatusEvidence === "full" || (refundStatusEvidence === "partial" && amountRefundedMinor === 0)) return null;
    const refundStatus: "NONE" | "PARTIAL" | "FULL" = amountRefundedMinor > 0 ? "PARTIAL" : "NONE";

    const disputeRaw = typeof payload.dispute_status === "string" ? payload.dispute_status.toUpperCase() : "UNKNOWN";
    if (disputeRaw === "OPEN" || disputeRaw === "LOST" || disputeRaw === "UNKNOWN" || !["NONE", "WON"].includes(disputeRaw)) return null;
    const disputeStatus: "NONE" | "OPEN" | "WON" | "LOST" =
      disputeRaw === "WON" ? "WON" : "NONE";

    const eligibleAmountMinor = row.amountMinor - amountRefundedMinor;
    if (eligibleAmountMinor <= 0) return null;

    const capturedAt = row.providerCapturedAt;

    return {
      provider: "RAZORPAY",
      organizationId: row.organizationId,
      subscriptionId: row.subscriptionId,
      paymentTransactionId: row.paymentTransactionId,
      paymentStatus: "CAPTURED",
      refundStatus,
      disputeStatus,
      eligibleAmountMinor,
      currency: row.currency,
      capturedAt,
      evidenceSource: "PROVIDER_PAYMENT_TRANSACTION",
      evidenceSnapshot: {
        razorpayPaymentId: row.razorpayPaymentId,
        razorpaySubscriptionId: row.razorpaySubscriptionId,
        actualPaidMinor: row.amountMinor,
        amountRefundedMinor,
        refundsDeductedExactlyOnce: true,
        discountsDeductedSeparately: false,
        eligibleAmountMinor,
        method: payload.method,
        sourcePaymentMethodEligibility: "KNOWN_RECURRING_METHOD_FRESH_DESTINATION_MANDATE_REQUIRED",
        periodStart: row.currentPeriodStart.toISOString(),
        periodEnd: row.currentPeriodEnd.toISOString(),
      },
    };
  }
}
