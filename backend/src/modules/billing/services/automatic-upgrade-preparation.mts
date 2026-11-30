/**
 * Disabled-by-default contracts for the future self-service upgrade flow.
 * This module has no API wiring, persistence writer, Razorpay adapter, payment
 * creator, invoice writer, or entitlement mutation path.
 */
export const DISABLED_AUTOMATIC_UPGRADE_EXECUTION = Object.freeze({
  quoteApi: false,
  paymentEvidence: false,
  paymentCreation: false,
  providerMutation: false,
  entitlementActivation: false,
  invoiceIssuance: false,
});

export function getAutomaticUpgradeAvailability() {
  return Object.freeze({
    enabled: false as const,
    quoteAvailable: false as const,
    paymentAuthorizationAvailable: false as const,
    providerMutationAvailable: false as const,
    entitlementActivationAvailable: false as const,
    eligibleTransitions: Object.freeze(["BASIC_TO_BUSINESS", "BASIC_TO_ENTERPRISE", "BUSINESS_TO_ENTERPRISE"]),
    supportedIntervals: Object.freeze(["MONTH", "YEAR"]),
    crossIntervalChanges: false as const,
    platformApprovalForStandardUpgrade: false as const,
    collectionMethod: null,
    blockers: Object.freeze([
      "Finance/Tax/Legal upgrade policy approval is pending",
      "Merchant identity and a disposable eligible Test Mode subscription are not verified",
      "Provider proration and billing-period behavior have not been verified",
      "Automatic upgrade execution remains disabled",
    ]),
  });
}

export type UpgradeCollectionMethod = "PROVIDER_MANAGED_PRORATION" | "SEPARATE_DIFFERENTIAL";

export interface AuthoritativeUpgradeQuote {
  id: string;
  organizationId: string;
  subscriptionId: string;
  sourcePaymentTransactionIds: readonly string[];
  sourcePlanCode: "BASIC" | "BUSINESS" | "ENTERPRISE";
  destinationPlanCode: "BASIC" | "BUSINESS" | "ENTERPRISE";
  interval: "MONTH" | "YEAR";
  currency: "INR";
  payableMinor: number;
  providerCollectionMethod: UpgradeCollectionMethod | null;
  policyVersion: string;
  catalogVersion: string;
  fingerprint: string;
  expiresAt: Date;
  authoritative: boolean;
  chargeable: boolean;
}

export interface UpgradeBuyerConsent {
  organizationId: string;
  actorUserId: string;
  quoteId: string;
  quoteFingerprint: string;
  policyVersion: string;
  catalogVersion: string;
  currency: string;
  acceptedAmountMinor: number;
  acceptedAt: Date;
  quoteExpiresAt: Date;
  idempotencyKey: string;
  consentVersion: string;
}

export class UpgradeExecutionDisabledError extends Error {
  constructor() {
    super("AUTOMATIC_UPGRADE_EXECUTION_DISABLED");
    this.name = "UpgradeExecutionDisabledError";
  }
}

/** Validates that server-persisted consent is bound to the exact immutable quote. */
export function assertUpgradeBuyerConsentMatches(input: {
  actor: { organizationId: string; userId: string };
  quote: AuthoritativeUpgradeQuote;
  consent: UpgradeBuyerConsent;
  now: Date;
}): true {
  const { actor, quote, consent, now } = input;
  if (!actor.organizationId?.trim() || !actor.userId?.trim() || quote.organizationId !== actor.organizationId || consent.organizationId !== actor.organizationId) {
    throw new Error("UPGRADE_CONSENT_TENANT_MISMATCH");
  }
  if (consent.actorUserId !== actor.userId) throw new Error("UPGRADE_CONSENT_ACTOR_MISMATCH");
  if (!quote.authoritative || !quote.chargeable || !quote.providerCollectionMethod) throw new Error("AUTHORITATIVE_UPGRADE_QUOTE_REQUIRED");
  if (!Number.isSafeInteger(quote.payableMinor) || quote.payableMinor < 0 || !Number.isSafeInteger(consent.acceptedAmountMinor)) {
    throw new Error("INVALID_UPGRADE_QUOTE_AMOUNT");
  }
  if (consent.quoteId !== quote.id || consent.quoteFingerprint !== quote.fingerprint ||
      consent.policyVersion !== quote.policyVersion || consent.catalogVersion !== quote.catalogVersion ||
      consent.currency !== quote.currency || consent.acceptedAmountMinor !== quote.payableMinor ||
      consent.quoteExpiresAt.getTime() !== quote.expiresAt.getTime() || !consent.idempotencyKey.trim() ||
      !consent.consentVersion.trim()) {
    throw new Error("UPGRADE_CONSENT_QUOTE_MISMATCH");
  }
  if (consent.acceptedAt > now || now >= quote.expiresAt || consent.acceptedAt >= quote.expiresAt) {
    throw new Error("UPGRADE_QUOTE_EXPIRED");
  }
  return true;
}

export interface UpgradePaymentEvidenceQuery {
  organizationId: string;
  quoteId: string;
  operationId: string;
  subscriptionId: string;
  paymentId: string;
  orderId: string;
  amountMinor: number;
  currency: string;
}

export interface VerifiedUpgradePaymentEvidence extends UpgradePaymentEvidenceQuery {
  provider: "RAZORPAY";
  captured: true;
  capturedAt: Date;
  refundedAmountMinor: number;
  disputeStatus: "NONE" | "OPEN" | "WON" | "LOST";
  signatureVerified: true;
  evidenceSource: "PROVIDER_API" | "SIGNED_WEBHOOK";
  evidenceFingerprint: string;
}

/** Implementations must query trusted provider/persisted evidence, never Buyer-supplied claims. */
export interface UpgradePaymentEvidenceVerifier {
  verify(input: UpgradePaymentEvidenceQuery): Promise<VerifiedUpgradePaymentEvidence | null>;
}

/** Safe placeholder until Finance/Tax and provider policies are approved. */
export class FailClosedUpgradePaymentEvidenceVerifier implements UpgradePaymentEvidenceVerifier {
  async verify(_input: UpgradePaymentEvidenceQuery): Promise<null> {
    return null;
  }
}

export type UpgradeOperationState =
  | "INTENT_COMMITTED"
  | "MUTATION_DISPATCHED"
  | "PROVIDER_CONFIRMED"
  | "RECONCILIATION_REQUIRED"
  | "COMPLETED"
  | "FAILED";

const allowedUpgradeOperationTransitions: Readonly<Record<UpgradeOperationState, readonly UpgradeOperationState[]>> = {
  INTENT_COMMITTED: ["MUTATION_DISPATCHED", "FAILED"],
  MUTATION_DISPATCHED: ["PROVIDER_CONFIRMED", "RECONCILIATION_REQUIRED", "FAILED"],
  PROVIDER_CONFIRMED: ["COMPLETED", "RECONCILIATION_REQUIRED"],
  RECONCILIATION_REQUIRED: ["PROVIDER_CONFIRMED", "FAILED"],
  COMPLETED: [],
  FAILED: [],
};

export function assertUpgradeOperationTransition(from: UpgradeOperationState, to: UpgradeOperationState): void {
  if (!allowedUpgradeOperationTransitions[from]?.includes(to)) {
    throw new Error(`INVALID_UPGRADE_OPERATION_TRANSITION:${from}->${to}`);
  }
}

/** Persistence/provider boundary to implement only after separate policy approval. */
export interface UpgradeOperationJournal {
  commitIntent(input: {
    organizationId: string;
    quoteId: string;
    consentId: string;
    idempotencyKey: string;
    expectedSourceProviderPlanId: string;
    destinationProviderPlanId: string;
    amountMinor: number;
    currency: "INR";
  }): Promise<{ operationId: string; state: "INTENT_COMMITTED"; fencingGeneration: bigint }>;
  claimForDispatch(input: { organizationId: string; operationId: string; fencingGeneration: bigint }): Promise<{ leaseToken: string } | null>;
  recordProviderEvidence(input: {
    organizationId: string;
    operationId: string;
    leaseToken: string;
    fencingGeneration: bigint;
    evidenceFingerprint: string;
  }): Promise<boolean>;
  requireReconciliation(input: { organizationId: string; operationId: string; leaseToken: string; fencingGeneration: bigint; reasonCode: string }): Promise<boolean>;
}

export interface UpgradeProviderMutationPort {
  /** Exactly one approved collection method per operation; ambiguous calls must be read/reconciled, never blindly retried. */
  updateSubscription(input: {
    operationId: string;
    idempotencyKey: string;
    providerSubscriptionId: string;
    expectedSourcePlanId: string;
    destinationPlanId: string;
    collectionMethod: UpgradeCollectionMethod;
    amountMinor: number;
    currency: "INR";
  }): Promise<{ providerSubscriptionId: string; planId: string; currentPeriodStart: Date; currentPeriodEnd: Date; chargePaymentId: string | null }>;
  fetchSubscription(providerSubscriptionId: string): Promise<{ providerSubscriptionId: string; planId: string; currentPeriodStart: Date; currentPeriodEnd: Date }>;
}
