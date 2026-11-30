import {
  assertUpgradeBuyerConsentMatches,
  UpgradeExecutionDisabledError,
  type AuthoritativeUpgradeQuote,
  type UpgradeBuyerConsent,
  type UpgradeOperationJournal,
  type UpgradePaymentEvidenceVerifier,
  type UpgradeProviderMutationPort,
} from "./automatic-upgrade-preparation.mts";

export interface UpgradeCreditReservationPort {
  reserve(input: {
    organizationId: string;
    quoteId: string;
    amountMinor: number;
    currency: "INR";
    idempotencyKey: string;
  }): Promise<{ reservationId: string }>;
  consume(input: { organizationId: string; reservationId: string }): Promise<void>;
  release(input: { organizationId: string; reservationId: string }): Promise<void>;
}

export interface UpgradeEntitlementActivationPort {
  activateUpgrade(input: {
    organizationId: string;
    subscriptionId: string;
    operationId: string;
    destinationPlanCode: "BASIC" | "BUSINESS" | "ENTERPRISE";
    evidenceFingerprint: string;
  }): Promise<void>;
}

export interface UpgradeInvoicePort {
  issueUpgradeDocument(input: {
    organizationId: string;
    operationId: string;
    paymentId: string | null;
    amountMinor: number;
    currency: "INR";
  }): Promise<{ invoiceId: string }>;
}

export interface AutomaticUpgradeExecutionInput {
  actor: { organizationId: string; userId: string };
  quote: AuthoritativeUpgradeQuote;
  consent: UpgradeBuyerConsent;
  providerSubscriptionId: string;
  expectedSourceProviderPlanId: string;
  destinationProviderPlanId: string;
  now?: Date;
}

/**
 * Durable financial execution orchestrator for automatic self-service upgrades.
 * Disabled by default; requires explicit execution gate enablement, authoritative
 * quote + consent binding, single-use credit reservation, lease-fenced dispatch,
 * and verified payment evidence before entitlement activation.
 */
export class AutomaticUpgradeExecutionService {
  constructor(
    private readonly journal: UpgradeOperationJournal,
    private readonly provider: UpgradeProviderMutationPort,
    private readonly evidenceVerifier: UpgradePaymentEvidenceVerifier,
    private readonly creditPort: UpgradeCreditReservationPort,
    private readonly entitlementPort: UpgradeEntitlementActivationPort,
    private readonly invoicePort: UpgradeInvoicePort,
    private readonly enabled: boolean = false,
  ) {}

  async execute(input: AutomaticUpgradeExecutionInput): Promise<{
    operationId: string;
    status: "COMPLETED" | "RECONCILIATION_REQUIRED";
    chargePaymentId: string | null;
    invoiceId: string | null;
  }> {
    if (!this.enabled) {
      throw new UpgradeExecutionDisabledError();
    }

    const now = input.now ?? new Date();
    assertUpgradeBuyerConsentMatches({
      actor: input.actor,
      quote: input.quote,
      consent: input.consent,
      now,
    });

    const reservation = await this.creditPort.reserve({
      organizationId: input.actor.organizationId,
      quoteId: input.quote.id,
      amountMinor: input.quote.payableMinor,
      currency: input.quote.currency,
      idempotencyKey: input.consent.idempotencyKey,
    });

    const intent = await this.journal.commitIntent({
      organizationId: input.actor.organizationId,
      quoteId: input.quote.id,
      consentId: input.consent.idempotencyKey,
      idempotencyKey: input.consent.idempotencyKey,
      expectedSourceProviderPlanId: input.expectedSourceProviderPlanId,
      destinationProviderPlanId: input.destinationProviderPlanId,
      amountMinor: input.quote.payableMinor,
      currency: input.quote.currency,
    });

    const lease = await this.journal.claimForDispatch({
      organizationId: input.actor.organizationId,
      operationId: intent.operationId,
      fencingGeneration: intent.fencingGeneration,
    });
    if (!lease) {
      throw new Error("UPGRADE_OPERATION_LEASE_CONTENDED");
    }

    let mutationResult: Awaited<ReturnType<UpgradeProviderMutationPort["updateSubscription"]>>;
    try {
      mutationResult = await this.provider.updateSubscription({
        operationId: intent.operationId,
        idempotencyKey: input.consent.idempotencyKey,
        providerSubscriptionId: input.providerSubscriptionId,
        expectedSourcePlanId: input.expectedSourceProviderPlanId,
        destinationPlanId: input.destinationProviderPlanId,
        collectionMethod: input.quote.providerCollectionMethod!,
        amountMinor: input.quote.payableMinor,
        currency: input.quote.currency,
      });
    } catch (error) {
      await this.journal.requireReconciliation({
        organizationId: input.actor.organizationId,
        operationId: intent.operationId,
        leaseToken: lease.leaseToken,
        fencingGeneration: intent.fencingGeneration,
        reasonCode: error instanceof Error ? error.message : "PROVIDER_MUTATION_AMBIGUOUS",
      });
      return {
        operationId: intent.operationId,
        status: "RECONCILIATION_REQUIRED",
        chargePaymentId: null,
        invoiceId: null,
      };
    }

    let evidenceFingerprint = `zero_payable:${intent.operationId}`;
    if (input.quote.payableMinor > 0) {
      if (!mutationResult.chargePaymentId) {
        await this.journal.requireReconciliation({
          organizationId: input.actor.organizationId,
          operationId: intent.operationId,
          leaseToken: lease.leaseToken,
          fencingGeneration: intent.fencingGeneration,
          reasonCode: "MISSING_CHARGE_PAYMENT_ID",
        });
        return {
          operationId: intent.operationId,
          status: "RECONCILIATION_REQUIRED",
          chargePaymentId: null,
          invoiceId: null,
        };
      }

      const evidence = await this.evidenceVerifier.verify({
        organizationId: input.actor.organizationId,
        quoteId: input.quote.id,
        operationId: intent.operationId,
        subscriptionId: input.quote.subscriptionId,
        paymentId: mutationResult.chargePaymentId,
        orderId: "",
        amountMinor: input.quote.payableMinor,
        currency: input.quote.currency,
      });

      if (!evidence || !evidence.captured || !evidence.signatureVerified) {
        await this.journal.requireReconciliation({
          organizationId: input.actor.organizationId,
          operationId: intent.operationId,
          leaseToken: lease.leaseToken,
          fencingGeneration: intent.fencingGeneration,
          reasonCode: "PAYMENT_EVIDENCE_UNVERIFIED",
        });
        return {
          operationId: intent.operationId,
          status: "RECONCILIATION_REQUIRED",
          chargePaymentId: mutationResult.chargePaymentId,
          invoiceId: null,
        };
      }
      evidenceFingerprint = evidence.evidenceFingerprint;
    }

    const recorded = await this.journal.recordProviderEvidence({
      organizationId: input.actor.organizationId,
      operationId: intent.operationId,
      leaseToken: lease.leaseToken,
      fencingGeneration: intent.fencingGeneration,
      evidenceFingerprint,
    });
    if (!recorded) {
      throw new Error("UPGRADE_STALE_LEASE_FENCING_REJECTED");
    }

    await this.creditPort.consume({
      organizationId: input.actor.organizationId,
      reservationId: reservation.reservationId,
    });

    const invoice = await this.invoicePort.issueUpgradeDocument({
      organizationId: input.actor.organizationId,
      operationId: intent.operationId,
      paymentId: mutationResult.chargePaymentId,
      amountMinor: input.quote.payableMinor,
      currency: input.quote.currency,
    });

    await this.entitlementPort.activateUpgrade({
      organizationId: input.actor.organizationId,
      subscriptionId: input.quote.subscriptionId,
      operationId: intent.operationId,
      destinationPlanCode: input.quote.destinationPlanCode,
      evidenceFingerprint,
    });

    return {
      operationId: intent.operationId,
      status: "COMPLETED",
      chargePaymentId: mutationResult.chargePaymentId,
      invoiceId: invoice.invoiceId,
    };
  }
}
