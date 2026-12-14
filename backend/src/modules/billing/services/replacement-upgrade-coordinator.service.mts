import type { Pool } from "pg";
import {
  PostgresUpgradeExecutionJournalRepository,
  type ReplacementUpgradeProviderStep,
  type UpgradeJournalLease,
} from "./upgrade-execution-journal.repository.mts";
import type {
  UpgradeCreditReservationPort,
  UpgradeEntitlementActivationPort,
  UpgradeInvoicePort,
} from "./automatic-upgrade-execution.service.mts";
import { UpgradeExecutionDisabledError } from "./automatic-upgrade-preparation.mts";
import { selectMutuallyExclusiveCollectionStrategy } from "../domain/upgrade-collection-strategy.mts";
import { ReplacementPaymentEvidenceVerifier, type ReplacementPaymentLookupPort } from "./replacement-payment-evidence-verifier.mts";
import { PostgresUpgradeFinancialFinalizationService } from "../repositories/upgrade-financial-execution.repository.mts";

export interface ReplacementProviderPort {
  createReplacementSubscription(input: {
    operationId: string;
    idempotencyKey: string;
    organizationId: string;
    sourceProviderSubscriptionId: string;
    destinationPlanId: string;
    totalCount: number;
  }): Promise<{ replacementSubscriptionId: string; shortUrl: string | null }>;
  verifyMandateAuthorization(input: {
    operationId: string;
    replacementSubscriptionId: string;
  }): Promise<{ authorized: boolean; paymentId: string | null }>;
  cancelOldSubscription(input: {
    operationId: string;
    idempotencyKey: string;
    oldSubscriptionId: string;
  }): Promise<{ cancelled: boolean }>;
}

export interface ReplacementUpgradeRequest {
  organizationId: string;
  subscriptionId: string;
  quoteId: string;
  actorUserId: string;
  idempotencyKey: string;
  sourcePlanCode: "BASIC" | "BUSINESS";
  destinationPlanCode: "BUSINESS" | "ENTERPRISE";
  interval: "MONTH" | "YEAR";
  quoteFingerprint: string;
  oldProviderSubscriptionId: string;
  destinationProviderPlanId: string;
  payableMinor: number;
  totalCount: number;
}

export interface ReplacementUpgradeResult {
  operationId: string;
  status: "COMPLETED" | "AWAITING_AUTHORIZATION" | "RECONCILIATION_REQUIRED";
  replacementSubscriptionId: string | null;
  chargePaymentId: string | null;
  invoiceId: string | null;
}

/**
 * Orchestrates the 15-step replacement-subscription upgrade lifecycle using
 * PostgresUpgradeExecutionJournalRepository, lease fencing, and durable
 * provider-step intents. Disabled by default.
 */
export class ReplacementUpgradeCoordinatorService {
  private readonly journal: PostgresUpgradeExecutionJournalRepository;
  private readonly finalizationService: PostgresUpgradeFinancialFinalizationService;
  private readonly paymentVerifier?: ReplacementPaymentEvidenceVerifier;

  constructor(
    private readonly pool: Pool,
    private readonly provider: ReplacementProviderPort,
    private readonly creditPort: UpgradeCreditReservationPort,
    private readonly entitlementPort: UpgradeEntitlementActivationPort,
    private readonly invoicePort: UpgradeInvoicePort,
    private readonly enabled: boolean = false,
    paymentLookup?: ReplacementPaymentLookupPort,
  ) {
    this.journal = new PostgresUpgradeExecutionJournalRepository(pool, enabled);
    this.finalizationService = new PostgresUpgradeFinancialFinalizationService(pool, enabled);
    if (paymentLookup) {
      this.paymentVerifier = new ReplacementPaymentEvidenceVerifier(paymentLookup);
    }
  }

  /**
   * Authoritative server-controlled execution entry point.
   * Loads quote, subscription, and destination price from PostgreSQL;
   * rejects expired quotes, cross-tenant access, or fingerprint tampering.
   */
  async executeFromPersistedQuote(input: {
    organizationId: string;
    actorUserId: string;
    quoteId: string;
    idempotencyKey: string;
    expectedQuoteFingerprint: string;
    totalCount?: number;
  }): Promise<ReplacementUpgradeResult> {
    if (!this.enabled) {
      throw new UpgradeExecutionDisabledError();
    }

    const qRes = await this.pool.query<{
      subscriptionId: string;
      requestFingerprint: string;
      proposedPayableMinor: number;
      sourcePlanCode: "BASIC" | "BUSINESS";
      destinationPlanCode: "BUSINESS" | "ENTERPRISE";
      interval: "MONTH" | "YEAR";
      oldProviderSubscriptionId: string | null;
      destinationProviderPlanId: string | null;
      destinationApproved: boolean;
      sourcePlanPriceId: string;
      destinationPlanPriceId: string;
      sourceInterval: string;
      destinationInterval: string;
      quoteStatus: string;
      quoteAuthoritative: boolean;
      quoteChargeable: boolean;
    }>(
      `SELECT
        q."subscriptionId",
        q."requestFingerprint",
        q."proposedPayableMinor",
        q."sourcePlanPriceId",
        q."destinationPlanPriceId",
        q.status AS "quoteStatus",
        q.authoritative AS "quoteAuthoritative",
        q.chargeable AS "quoteChargeable",
        sp.code AS "sourcePlanCode",
        dp.code AS "destinationPlanCode",
        spp.interval::text AS interval,
        spp.interval::text AS "sourceInterval",
        dpp.interval::text AS "destinationInterval",
        s."razorpaySubscriptionId" AS "oldProviderSubscriptionId",
        dpp."razorpayPlanId" AS "destinationProviderPlanId",
        dpp."isApproved" AS "destinationApproved"
      FROM billing_upgrade_quotes q
      JOIN organization_subscriptions s ON s.id = q."subscriptionId" AND s."organizationId" = q."organizationId"
      JOIN plan_prices spp ON spp.id = q."sourcePlanPriceId"
      JOIN plans sp ON sp.id = spp."planId"
      JOIN plan_prices dpp ON dpp.id = q."destinationPlanPriceId"
      JOIN plans dp ON dp.id = dpp."planId"
      WHERE q.id = $1
        AND q."organizationId" = $2
        AND q."expiresAt" > clock_timestamp()
        AND s.status = 'ACTIVE'`,
      [input.quoteId, input.organizationId],
    );

    const row = qRes.rows[0];
    if (!row) {
      throw new Error("UPGRADE_QUOTE_MISSING_EXPIRED_OR_CROSS_TENANT");
    }
    if (row.requestFingerprint !== input.expectedQuoteFingerprint) {
      throw new Error("UPGRADE_QUOTE_FINGERPRINT_MISMATCH");
    }
    if (!row.destinationApproved || !row.destinationProviderPlanId || !row.oldProviderSubscriptionId) {
      throw new Error("UPGRADE_CATALOG_OR_SUBSCRIPTION_UNAPPROVED");
    }
    // Demonstration quotes are intentionally non-authoritative and non-chargeable.
    // This coordinator has no approved collection implementation, so accepting
    // one here would allow a test/demo amount to reach provider subscription creation.
    if (!row.quoteAuthoritative || !row.quoteChargeable || row.quoteStatus !== "READY") {
      throw new Error("UPGRADE_QUOTE_NOT_AUTHORITATIVE_OR_CHARGEABLE");
    }
    if (row.sourceInterval !== row.destinationInterval) {
      throw new Error("UPGRADE_CROSS_INTERVAL_CHANGE_UNSUPPORTED");
    }

    return this.execute({
      organizationId: input.organizationId,
      subscriptionId: row.subscriptionId,
      quoteId: input.quoteId,
      actorUserId: input.actorUserId,
      idempotencyKey: input.idempotencyKey,
      sourcePlanCode: row.sourcePlanCode,
      destinationPlanCode: row.destinationPlanCode,
      interval: row.interval,
      quoteFingerprint: row.requestFingerprint,
      oldProviderSubscriptionId: row.oldProviderSubscriptionId,
      destinationProviderPlanId: row.destinationProviderPlanId,
      payableMinor: row.proposedPayableMinor,
      totalCount: input.totalCount ?? (row.interval === "YEAR" ? 100 : 1200),
    });
  }

  private async execute(input: ReplacementUpgradeRequest): Promise<ReplacementUpgradeResult> {
    if (!this.enabled) {
      throw new UpgradeExecutionDisabledError();
    }

    const prep = await this.journal.createPreparation({
      organizationId: input.organizationId,
      subscriptionId: input.subscriptionId,
      quoteId: input.quoteId,
      idempotencyKey: input.idempotencyKey,
      sourceProviderSubscriptionId: input.oldProviderSubscriptionId,
      sourcePlanId: input.sourcePlanCode,
      destinationPlanId: input.destinationProviderPlanId,
      paymentMethod: "card",
      consentVersion: "upgrade-replacement-v1",
      policyVersion: "V1",
      consent: {
        actorUserId: input.actorUserId,
        quoteFingerprint: input.quoteFingerprint,
        interval: input.interval,
      },
    });

    const lease = await this.journal.claimLease({
      organizationId: input.organizationId,
      operationId: prep.id,
      leaseMs: 30_000,
    });
    if (!lease) {
      throw new Error("UPGRADE_OPERATION_LEASE_CONTENDED");
    }

    try {
      // Step 2: Select mutually exclusive collection strategy
      selectMutuallyExclusiveCollectionStrategy({
        payableMinor: input.payableMinor,
        // No provider adapter currently attests to an eligible, amount-bounded
        // proration or implements differential collection. Unknown is fail-closed.
        providerManagedProrationVerified: false,
        futureStartAddonVerified: false,
        separateDifferentialVerified: false,
      });

      const reservation = await this.creditPort.reserve({
        organizationId: input.organizationId,
        quoteId: input.quoteId,
        amountMinor: input.payableMinor,
        currency: "INR",
        idempotencyKey: input.idempotencyKey,
      });

      // Step 4-5: Create replacement subscription
      await this.journal.transitionSyntheticState({
        organizationId: input.organizationId,
        operationId: prep.id,
        lease,
        from: "PREPARATION_ONLY",
        to: "PREPARED",
      });
      await this.journal.transitionSyntheticState({
        organizationId: input.organizationId,
        operationId: prep.id,
        lease,
        from: "PREPARED",
        to: "REPLACEMENT_CREATE_PENDING",
      });
      const createStep = await this.runStep(
        input.organizationId,
        prep.id,
        lease,
        "REPLACEMENT_SUBSCRIPTION",
        `create-repl:${prep.id}`,
        () =>
          this.provider.createReplacementSubscription({
            operationId: prep.id,
            idempotencyKey: `create-repl:${prep.id}`,
            organizationId: input.organizationId,
            sourceProviderSubscriptionId: input.oldProviderSubscriptionId,
            destinationPlanId: input.destinationProviderPlanId,
            totalCount: input.totalCount,
          }),
      );
      if (!createStep.ok) {
        return {
          operationId: prep.id,
          status: "RECONCILIATION_REQUIRED",
          replacementSubscriptionId: null,
          chargePaymentId: null,
          invoiceId: null,
        };
      }
      const replacementSubscriptionId = createStep.value.replacementSubscriptionId;

      // Step 6-7: Verify mandate authorization
      await this.journal.transitionSyntheticState({
        organizationId: input.organizationId,
        operationId: prep.id,
        lease,
        from: "REPLACEMENT_CREATE_PENDING",
        to: "REPLACEMENT_AUTH_PENDING",
      });
      const mandateStep = await this.runStep(
        input.organizationId,
        prep.id,
        lease,
        "REPLACEMENT_AUTHORIZATION",
        `verify-mandate:${prep.id}`,
        () =>
          this.provider.verifyMandateAuthorization({
            operationId: prep.id,
            replacementSubscriptionId,
          }),
      );
      if (!mandateStep.ok) {
        return {
          operationId: prep.id,
          status: "RECONCILIATION_REQUIRED",
          replacementSubscriptionId,
          chargePaymentId: null,
          invoiceId: null,
        };
      }
      if (!mandateStep.value.authorized) {
        return {
          operationId: prep.id,
          status: "AWAITING_AUTHORIZATION",
          replacementSubscriptionId,
          chargePaymentId: null,
          invoiceId: null,
        };
      }
      const chargePaymentId = mandateStep.value.paymentId;

      if (input.payableMinor > 0) {
        if (!this.paymentVerifier) {
          return {
            operationId: prep.id,
            status: "RECONCILIATION_REQUIRED",
            replacementSubscriptionId,
            chargePaymentId,
            invoiceId: null,
          };
        }
        if (!chargePaymentId) {
          return {
            operationId: prep.id,
            status: "RECONCILIATION_REQUIRED",
            replacementSubscriptionId,
            chargePaymentId: null,
            invoiceId: null,
          };
        }
        const verifiedPayment = await this.paymentVerifier.verify({
          organizationId: input.organizationId,
          quoteId: input.quoteId,
          operationId: prep.id,
          subscriptionId: input.subscriptionId,
          paymentId: chargePaymentId,
          orderId: "",
          amountMinor: input.payableMinor,
          currency: "INR",
        });
        if (!verifiedPayment) {
          return {
            operationId: prep.id,
            status: "RECONCILIATION_REQUIRED",
            replacementSubscriptionId,
            chargePaymentId,
            invoiceId: null,
          };
        }
      }

      // Step 10-11: Cancel old subscription
      await this.journal.transitionSyntheticState({
        organizationId: input.organizationId,
        operationId: prep.id,
        lease,
        from: "REPLACEMENT_AUTH_PENDING",
        to: "REPLACEMENT_ACTIVE",
      });
      await this.journal.transitionSyntheticState({
        organizationId: input.organizationId,
        operationId: prep.id,
        lease,
        from: "REPLACEMENT_ACTIVE",
        to: "OLD_CANCEL_PENDING",
      });
      const cancelStep = await this.runStep(
        input.organizationId,
        prep.id,
        lease,
        "OLD_SUBSCRIPTION_CANCELLATION",
        `cancel-old:${prep.id}`,
        () =>
          this.provider.cancelOldSubscription({
            operationId: prep.id,
            idempotencyKey: `cancel-old:${prep.id}`,
            oldSubscriptionId: input.oldProviderSubscriptionId,
          }),
      );
      if (!cancelStep.ok || !cancelStep.value.cancelled) {
        return {
          operationId: prep.id,
          status: "RECONCILIATION_REQUIRED",
          replacementSubscriptionId,
          chargePaymentId,
          invoiceId: null,
        };
      }

      // Step 12: Financial finalization (consume credit)
      await this.creditPort.consume({
        organizationId: input.organizationId,
        reservationId: reservation.reservationId,
      });

      // Step 13: Entitlement activation
      await this.entitlementPort.activateUpgrade({
        organizationId: input.organizationId,
        subscriptionId: input.subscriptionId,
        operationId: prep.id,
        destinationPlanCode: input.destinationPlanCode,
        evidenceFingerprint: `repl:${replacementSubscriptionId}:${chargePaymentId ?? "none"}`,
      });

      // Step 14: Invoice processing
      const invoice = await this.invoicePort.issueUpgradeDocument({
        organizationId: input.organizationId,
        operationId: prep.id,
        paymentId: chargePaymentId,
        amountMinor: input.payableMinor,
        currency: "INR",
      });

      await this.journal.transitionSyntheticState({
        organizationId: input.organizationId,
        operationId: prep.id,
        lease,
        from: "OLD_CANCEL_PENDING",
        to: "COMPLETED",
      });

      return {
        operationId: prep.id,
        status: "COMPLETED",
        replacementSubscriptionId,
        chargePaymentId,
        invoiceId: invoice.invoiceId,
      };
    } finally {
      await this.journal.releaseLease({
        organizationId: input.organizationId,
        operationId: prep.id,
        lease,
      });
    }
  }

  private async runStep<T>(
    organizationId: string,
    operationId: string,
    lease: UpgradeJournalLease,
    step: ReplacementUpgradeProviderStep,
    idempotencyKey: string,
    fn: () => Promise<T>,
  ): Promise<{ ok: true; value: T } | { ok: false }> {
    const intent = await this.journal.commitProviderStepIntent({
      organizationId,
      operationId,
      lease,
      step,
      idempotencyKey,
      requestFingerprint: idempotencyKey,
    });
    if (!intent.dispatch) {
      if (intent.status === "CONFIRMED") {
        const row = await this.pool.query<{ responseSnapshot: T }>(
          `SELECT "responseSnapshot" FROM billing_upgrade_provider_steps WHERE id = $1 AND "organizationId" = $2`,
          [intent.stepId, organizationId],
        );
        return { ok: true, value: (row.rows[0]?.responseSnapshot ?? {}) as T };
      }
      return { ok: false };
    }
    try {
      const value = await fn();
      await this.journal.recordProviderStepConfirmed({
        organizationId,
        operationId,
        stepId: intent.stepId,
        step,
        lease,
        providerObjectId: null,
        responseFingerprint: idempotencyKey,
        responseSnapshot: (value ?? {}) as Record<string, unknown>,
        confirmationSource: "DIRECT_RESPONSE",
      });
      return { ok: true, value };
    } catch (error) {
      await this.journal.markProviderStepAmbiguous({
        organizationId,
        operationId,
        stepId: intent.stepId,
        lease,
        errorCode: error instanceof Error ? error.message : "PROVIDER_STEP_AMBIGUOUS",
      });
      return { ok: false };
    }
  }
}
