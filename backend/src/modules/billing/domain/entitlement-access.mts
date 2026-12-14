import type { CommercialPolicy } from "./commercial-policy.mts";
import { BASIC_FREE_TRIAL_CATALOG } from "./basic-free-trial.mts";

export interface EntitlementEvidence {
  enforced: boolean;
  organizationStatus: "ACTIVE" | "TRIAL" | "SUSPENDED";
  subscription: null | {
    status: "TRIALING" | "PENDING_AUTHORIZATION" | "ACTIVE" | "PAST_DUE" | "SCHEDULED_CANCELLATION" | "CANCELED" | "EXPIRED";
    syntheticUpgradeVerified?: boolean;
    providerSubscriptionId: string | null;
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
    trialEndsAt: Date | null;
    createdAt: Date;
    price: null | {
      planCode: string;
      interval: "MONTH" | "YEAR";
      amountMinor: number | null;
      currency: string;
      razorpayPlanId: string | null;
      approved: boolean;
      effectiveFrom: Date | null;
      effectiveUntil: Date | null;
    };
    trialCatalog?: {
      planCode?: string;
      enabled: boolean;
      code: string;
      version: number;
      durationDays: number;
      perOrganizationLimit: number;
      paymentMethodRequired: boolean;
      postExpiryBehavior: string;
      policyVersion: string;
      trialDecisionRef: string;
      entitlementDecisionRef: string;
      catalogDecisionRef: string;
      decouplingDecisionRef: string;
      effectiveFrom: Date;
      effectiveUntil: Date | null;
    } | null;
    entitlementBridgeEnabled?: boolean;
    trialEntitlementBridgeEnabled?: boolean;
    trialCatalogRuntimeEnabled?: boolean;
    successfulPayments: Array<{ amountMinor: number; currency: string; providerCreatedAt: Date | null; providerPaymentId: string | null }>;
  };
}

function priceIsApproved(evidence: NonNullable<EntitlementEvidence["subscription"]>, now: Date) {
  const { price } = evidence;
  if (!price) return false;
  // Platform-managed active plan-price versions are the checkout catalog source
  // of truth. The recurring policy still gates terms, payments, and entitlement
  // activation; it no longer duplicates the plan amount and provider ID.
  // effectiveUntil only stops a price from being offered to new checkouts. A
  // subscription keeps its immutable price version through its paid period.
  return Boolean(price.approved && price.amountMinor && price.amountMinor > 0 && price.razorpayPlanId &&
    price.effectiveFrom && price.effectiveFrom <= now);
}

function hasPeriodPayment(evidence: NonNullable<EntitlementEvidence["subscription"]>, now: Date) {
  const { currentPeriodStart, currentPeriodEnd, price } = evidence;
  if (!currentPeriodStart || !currentPeriodEnd || !price) return false;
  return evidence.successfulPayments.some((payment) => Boolean(payment.providerPaymentId?.trim() && payment.providerCreatedAt) && payment.providerCreatedAt! <= now &&
    payment.amountMinor === price.amountMinor && payment.currency === price.currency &&
    payment.providerCreatedAt! >= currentPeriodStart && payment.providerCreatedAt! <= currentPeriodEnd);
}

export function hasEffectiveBillingEntitlement(
  evidence: EntitlementEvidence,
  policy: CommercialPolicy,
  now = new Date(),
): boolean {
  if (evidence.organizationStatus === "SUSPENDED") return false;
  if (!evidence.enforced) return true;
  const subscription = evidence.subscription;
  if (!subscription) return false;

  if (subscription.status === "TRIALING") {
    const trial = policy.trial;
    const completeAndApproved = trial.approved && Boolean(trial.decisionRef) && trial.enabled === true &&
      trial.durationDays !== null && trial.perOrganizationLimit !== null &&
      trial.paymentMethodRequired !== null && trial.postExpiryBehavior !== null && trial.postExpiryBehavior !== "OTHER";
    if (subscription.trialCatalog) {
      const catalog = subscription.trialCatalog;
      const productTrialIsValid = catalog.planCode === BASIC_FREE_TRIAL_CATALOG.planCode && catalog.enabled &&
        catalog.code === BASIC_FREE_TRIAL_CATALOG.code && catalog.version === BASIC_FREE_TRIAL_CATALOG.version &&
        catalog.durationDays === BASIC_FREE_TRIAL_CATALOG.durationDays &&
        catalog.perOrganizationLimit === BASIC_FREE_TRIAL_CATALOG.perOrganizationLimit &&
        catalog.paymentMethodRequired === BASIC_FREE_TRIAL_CATALOG.paymentMethodRequired &&
        catalog.postExpiryBehavior === BASIC_FREE_TRIAL_CATALOG.postExpiryBehavior &&
        catalog.policyVersion === BASIC_FREE_TRIAL_CATALOG.policyVersion &&
        catalog.trialDecisionRef === BASIC_FREE_TRIAL_CATALOG.trialDecisionRef &&
        catalog.entitlementDecisionRef === BASIC_FREE_TRIAL_CATALOG.entitlementDecisionRef &&
        catalog.catalogDecisionRef === BASIC_FREE_TRIAL_CATALOG.catalogDecisionRef &&
        catalog.decouplingDecisionRef === BASIC_FREE_TRIAL_CATALOG.decouplingDecisionRef &&
        catalog.effectiveFrom <= now && (!catalog.effectiveUntil || catalog.effectiveUntil > now) &&
        subscription.providerSubscriptionId === null && subscription.successfulPayments.length === 0;
      return Boolean(productTrialIsValid && subscription.trialEndsAt &&
        subscription.trialEndsAt > now && subscription.currentPeriodStart && subscription.currentPeriodEnd &&
        subscription.currentPeriodStart <= now && subscription.currentPeriodEnd.getTime() === subscription.trialEndsAt.getTime() &&
        subscription.trialEndsAt.getTime() - subscription.currentPeriodStart.getTime() === 30 * 86_400_000 &&
        subscription.trialEndsAt.getTime() <= subscription.createdAt.getTime() + 30 * 86_400_000);
    }
    // Backward compatibility for historical price-linked trials. New trials use
    // TrialCatalogEntry and can never satisfy the paid branch below.
    if (!completeAndApproved || !priceIsApproved(subscription, now) || !subscription.trialEndsAt || subscription.trialEndsAt <= now ||
      subscription.trialEndsAt.getTime() > subscription.createdAt.getTime() + trial.durationDays! * 86_400_000) return false;
    return trial.paymentMethodRequired !== true || subscription.providerSubscriptionId !== null;
  }

  if (!priceIsApproved(subscription, now)) return false;

  if (subscription.status === "ACTIVE" || subscription.status === "SCHEDULED_CANCELLATION") {
    if (subscription.syntheticUpgradeVerified === true) {
      return Boolean(subscription.providerSubscriptionId?.trim() && subscription.currentPeriodStart && subscription.currentPeriodEnd &&
        subscription.currentPeriodStart <= now && subscription.currentPeriodEnd > now);
    }
    return Boolean(subscription.providerSubscriptionId?.trim() && subscription.currentPeriodStart && subscription.currentPeriodEnd &&
      subscription.currentPeriodStart <= now && subscription.currentPeriodEnd > now && hasPeriodPayment(subscription, now));
  }

  if (subscription.status === "PAST_DUE") {
    const renewal = policy.renewal;
    if (!renewal.approved || !renewal.decisionRef || renewal.gracePeriodDays == null || renewal.restriction !== "NONE") return false;
    if (!subscription.providerSubscriptionId?.trim() || !subscription.currentPeriodEnd || subscription.currentPeriodEnd.getTime() + renewal.gracePeriodDays * 86_400_000 <= now.getTime()) return false;
    return hasPeriodPayment(subscription, now);
  }

  return false;
}
