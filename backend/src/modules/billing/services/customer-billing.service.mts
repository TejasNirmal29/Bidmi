import { getPlanUsage } from "@/lib/planLimits.mts";
import {
  PENDING_COMMERCIAL_POLICY,
  cancellationPolicyBlockers,
  type CommercialPolicy,
} from "../domain/commercial-policy.mts";
import { readCommercialPolicy } from "../domain/commercial-policy-runtime.mts";
import { readRazorpayConfig } from "../providers/razorpay/config.mts";
import { PrismaCustomerBillingRepository } from "../repositories/customer-billing.repository.mts";
import { hasEffectiveBillingEntitlement } from "../domain/entitlement-access.mts";
import { isLocalTestAnnualCheckoutEnabled, isLocalTestSandbox } from "../domain/test-sandbox-policy.mts";
import { PROPOSED_GST_18_BASIS_POINTS } from "../domain/subscription-tax.mts";
import { BASIC_FREE_TRIAL_CATALOG } from "../domain/basic-free-trial.mts";

type CustomerBillingSummary = NonNullable<Awaited<ReturnType<PrismaCustomerBillingRepository["getSubscription"]>>>;
type CustomerBillingSummaryWithAccess = Omit<CustomerBillingSummary, "subscription"> & {
  keyId?: string | null;
  subscription: (NonNullable<CustomerBillingSummary["subscription"]> & { entitlementActive: boolean; paidAccessActive: boolean; paidAccessStatus: string; trialActive: boolean; trialDaysRemaining: number | null }) | null;
};

// These catalogs are returned to buyers and anonymous visitors. Keep operational
// policy details (including environment variable names and provider readiness)
// in the platform billing diagnostics instead of exposing them here.
function customerCheckoutBlockers(checkoutReady: boolean): string[] {
  return checkoutReady ? [] : ["Checkout is unavailable while billing setup is being finalized."];
}

function approvedCommercialTerms(policy: CommercialPolicy) {
  return {
    renewal: policy.renewal.approved && policy.renewal.decisionRef ? {
      retryAfterDays: policy.renewal.retryAfterDays,
      gracePeriodDays: policy.renewal.gracePeriodDays,
      restriction: policy.renewal.restriction,
    } : null,
    cancellation: policy.cancellation.approved && policy.cancellation.decisionRef ? {
      effectiveTiming: policy.cancellation.effectiveTiming,
      reactivationAllowed: policy.cancellation.reactivationAllowed,
      retentionDays: policy.cancellation.retentionDays,
      retentionMode: policy.cancellation.retentionMode,
    } : null,
    tax: policy.tax.approved && policy.tax.decisionRef ? { pricingMode: policy.tax.pricingMode } : null,
    invoice: policy.invoice.approved && policy.invoice.decisionRef ? {
      approved: true,
      issuer: policy.invoice.issuer,
      authoritativeDocument: policy.invoice.authoritativeDocument,
    } : null,
  };
}

function applyCustomerPlanPolicy<T extends {
  code: string;
  supportTier?: string | null;
  features?: Record<string, boolean>;
  limits?: Record<string, number | null>;
  procurement?: Record<string, unknown> | null;
}>(plan: T): T {
  const code = plan.code.toUpperCase();
  if (!["BASIC", "BUSINESS", "ENTERPRISE"].includes(code)) return plan;
  return {
    ...plan,
    supportTier: null,
    features: {
      ...plan.features,
      featureWhiteLabel: false,
    },
    limits: {
      ...plan.limits,
      maxVendors: null,
      maxSuperAdmins: code === "BASIC" ? 1 : code === "BUSINESS" ? 2 : plan.limits?.maxSuperAdmins ?? null,
      maxEmployees: code === "BASIC" ? 2 : code === "BUSINESS" ? 5 : plan.limits?.maxEmployees ?? null,
      monthlyBidLimit: code === "BASIC" ? 250 : code === "BUSINESS" ? 500 : null,
      storageMb: null,
    },
    procurement: {
      ...plan.procurement,
      enabled: true,
      tier: "UNIVERSAL",
      monthlyRequestLimit: null,
      offerTiers: ["L1", "L2", "L3"],
    },
  };
}

export class CustomerBillingService {
  constructor(
    private readonly repository = new PrismaCustomerBillingRepository(),
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly manualTestCheckoutEnabled: () => Promise<boolean> = async () => true,
    private readonly taxInvoicePathReady = false,
    private readonly localTestSandbox = false,
  ) {}

  private sandboxEnabled(): boolean {
    return this.localTestSandbox && isLocalTestSandbox(this.env);
  }

  async listPlans(organizationId: string) {
    let policy: CommercialPolicy = PENDING_COMMERCIAL_POLICY;
    try { policy = readCommercialPolicy(this.env); } catch { /* malformed policy means unavailable, never an API crash */ }
    const [configured, subscriptionSummary] = await Promise.all([
      this.repository.listCurrentPlans(organizationId, { code: BASIC_FREE_TRIAL_CATALOG.code, version: BASIC_FREE_TRIAL_CATALOG.version }),
      this.getSubscription(organizationId, { limit: 1, offset: 0 }),
    ]);
    const entitledSubscription = subscriptionSummary?.subscription?.entitlementActive ? subscriptionSummary.subscription : null;
    const paidPeriodActive = Boolean(
      subscriptionSummary?.subscription?.paidAccessActive &&
      (!subscriptionSummary.subscription.currentPeriodEnd ||
        new Date(subscriptionSummary.subscription.currentPeriodEnd).getTime() > Date.now()),
    );
    const assignedPrice = subscriptionSummary?.organizationPlan?.assignedPlanPrice ?? null;
    const assignedPaidAwaitingAuthorization = Boolean(
      assignedPrice && assignedPrice.amountMinor != null && assignedPrice.amountMinor > 0 &&
      !subscriptionSummary?.subscription &&
      !subscriptionSummary?.organizationPlan?.platformAccessUntil,
    );
    const currentPlanCode = entitledSubscription?.planCode ?? configured.currentPlanCode;
    const currentPlanInterval = entitledSubscription?.interval ?? null;
    const tierRank: Record<string, number> = { BASIC: 1, BUSINESS: 2, ENTERPRISE: 3 };
    const currentTierRank = tierRank[currentPlanCode.toUpperCase()] ?? 0;
    const sandbox = this.sandboxEnabled();
    const configuredPrices = configured.plans.flatMap((plan) => plan.prices)
      .filter((price) => price.amountMinor > 0 && Boolean(price.razorpayPlanId));
    // Starting a Razorpay subscription only requires configured provider credentials,
    // an active plan price mapping, and an organization billing customer. Finance
    // approval workflows and invoice issuance are handled separately from checkout.
    const providerConfig = readRazorpayConfig(this.env);
    const checkoutAvailable = providerConfig.enabled && configured.hasBillingCustomer && configuredPrices.length > 0;
    const annualTestCheckout = sandbox && isLocalTestAnnualCheckoutEnabled(this.env);
    const plans = configured.plans.flatMap((rawPlan) => {
      const plan = applyCustomerPlanPolicy(rawPlan);
      const planTierRank = tierRank[plan.code.toUpperCase()] ?? 0;
      if (paidPeriodActive && currentTierRank > 0 && planTierRank > 0 && planTierRank < currentTierRank) {
        return [];
      }
      if (assignedPaidAwaitingAuthorization && plan.code.toUpperCase() !== currentPlanCode.toUpperCase()) {
        return [];
      }
      const prices = plan.prices.flatMap((price) => {
        if (paidPeriodActive && plan.code.toUpperCase() === currentPlanCode.toUpperCase() &&
            currentPlanInterval === "YEAR" && price.interval === "MONTH") {
          return [];
        }
        if (assignedPaidAwaitingAuthorization) {
          if (!assignedPrice?.available || price.interval !== assignedPrice.interval ||
              price.amountMinor !== assignedPrice.amountMinor ||
              price.razorpayPlanId !== assignedPrice.razorpayPlanId) {
            return [];
          }
        }
        const sandboxPriceEligible = !sandbox || (policy.prices.some((candidate) => candidate.approved && candidate.approvalRef &&
          candidate.planCode === plan.code && candidate.interval === price.interval &&
          candidate.currency === price.currency && candidate.amountMinor === price.amountMinor &&
          candidate.razorpayPlanId === price.razorpayPlanId) && ["BASIC", "BUSINESS", "ENTERPRISE"].includes(plan.code) &&
          (price.interval === "MONTH" || (annualTestCheckout && price.interval === "YEAR")));
        const exceedsRazorpayLimit = price.amountMinor > 50_000_000;
        const providerPriceAvailable = price.amountMinor > 0 && Boolean(price.razorpayPlanId);
        const taxRateBasisPoints = policy.tax.approved && policy.tax.pricingMode === "INCLUSIVE" && policy.tax.decisionRef
          ? PROPOSED_GST_18_BASIS_POINTS : null;
        return [{
          interval: price.interval,
          currency: price.currency,
          amountMinor: price.amountMinor,
          razorpayPlanId: price.razorpayPlanId,
          checkoutAvailable: checkoutAvailable && providerPriceAvailable && sandboxPriceEligible && !exceedsRazorpayLimit,
          ...(exceedsRazorpayLimit
            ? { checkoutUnavailableReason: "Exceeds ₹5,00,000 Razorpay per-transaction limit. Contact sales for annual invoice billing." }
            : {}),
          taxRateBasisPoints,
          taxInclusive: taxRateBasisPoints != null,
        }];
      });
      return [{
        code: plan.code,
        name: plan.name,
        description: plan.description,
        trialDurationDays: plan.trialDurationDays,
        current: plan.code === currentPlanCode,
        trialAvailable: this.trialCatalogReady(plan.code, plan.trialCatalogAvailable),
        features: plan.features,
        limits: plan.limits,
        procurement: plan.procurement,
        prices,
        priceApprovalStatus: prices.length ? "ACTIVE" : "NOT_CONFIGURED",
        contactSales: false,
        contactSalesAvailable: false,
        enterpriseCheckoutMode: plan.code === "ENTERPRISE" ? "FIXED_PRICE" : null,
        contactSalesUrl: null,
      }];
    });
    return {
      currentPlanCode,
      currentPlanInterval,
      currentPlanEntitled: Boolean(entitledSubscription),
      currentPlanIsPaid: Boolean(subscriptionSummary?.subscription?.paidAccessActive),
      sandbox,
      environmentLabel: sandbox ? "TEST / NOT REAL MONEY" : null,
      checkoutAvailable,
      keyId: checkoutAvailable ? this.env.RAZORPAY_KEY_ID ?? null : null,
      capabilities: {
        checkout: checkoutAvailable,
        trial: plans.some((plan) => plan.trialAvailable),
        planChanges: true,
        cancellation: true,
        paymentRetries: false,
        paymentMethodUpdates: false,
        manualRenewal: true,
      },
      trial: plans.some((plan) => plan.trialAvailable)
        ? { approved: true, durationDays: BASIC_FREE_TRIAL_CATALOG.durationDays, paymentMethodRequired: false }
        : null,
      policyBlockers: customerCheckoutBlockers(checkoutAvailable),
      commercialTerms: approvedCommercialTerms(policy),
      plans,
    };
  }

  async listPublicPlans() {
    let policy: CommercialPolicy = PENDING_COMMERCIAL_POLICY;
    try { policy = readCommercialPolicy(this.env); } catch { /* invalid configuration stays unpublished */ }
    const configured = await this.repository.listPublicPlans({ code: BASIC_FREE_TRIAL_CATALOG.code, version: BASIC_FREE_TRIAL_CATALOG.version });
    const sandbox = this.sandboxEnabled();
    const configuredPrices = configured.plans.flatMap((plan) => plan.prices)
      .filter((price) => price.amountMinor > 0 && Boolean(price.razorpayPlanId));
    const policyBlockers: string[] = [];
    const providerReady = readRazorpayConfig(this.env).enabled;
    const plans = configured.plans.map((rawPlan) => {
      const plan = applyCustomerPlanPolicy(rawPlan);
      const prices = (plan.prices ?? []).flatMap((price) => {
        const sandboxPriceEligible = !sandbox || (policy.prices.some((candidate) => candidate.approved && candidate.approvalRef &&
          candidate.planCode === plan.code && candidate.interval === price.interval &&
          candidate.currency === price.currency && candidate.amountMinor === price.amountMinor &&
          candidate.razorpayPlanId === price.razorpayPlanId) && ["BASIC", "BUSINESS", "ENTERPRISE"].includes(plan.code) &&
          (price.interval === "MONTH" || (isLocalTestAnnualCheckoutEnabled(this.env) && price.interval === "YEAR")));
        const exceedsRazorpayLimit = price.amountMinor > 50_000_000;
        const providerPriceAvailable = price.amountMinor > 0 && Boolean(price.razorpayPlanId);
        const taxRateBasisPoints = policy.tax.approved && policy.tax.pricingMode === "INCLUSIVE" && policy.tax.decisionRef
          ? PROPOSED_GST_18_BASIS_POINTS : null;
        return [{ interval: price.interval, currency: price.currency, amountMinor: price.amountMinor,
          taxRateBasisPoints,
          taxInclusive: taxRateBasisPoints != null,
          checkoutEligible: providerReady && providerPriceAvailable && sandboxPriceEligible && !exceedsRazorpayLimit,
          ...(exceedsRazorpayLimit
            ? { checkoutUnavailableReason: "Exceeds ₹5,00,000 Razorpay per-transaction limit. Contact sales for annual invoice billing." }
            : {}) }];
      });
      return {
        code: plan.code,
        name: plan.name,
        description: plan.description,
        supportTier: plan.supportTier,
        features: plan.features,
        limits: plan.limits,
        procurement: plan.procurement,
        isDefault: plan.isDefault,
        trialDurationDays: plan.trialDurationDays,
        trialAvailable: this.trialCatalogReady(plan.code, plan.trialCatalogAvailable),
        prices,
        priceApprovalStatus: prices.length ? "ACTIVE" : "NOT_CONFIGURED",
        planDefinitionConfigured: true,
        contactSales: false,
        contactSalesUrl: null,
      };
    });
    const availableIntervals = [...new Set(plans.flatMap((plan) => plan.prices.map((price) => price.interval)))];
    const checkoutIntervals = configuredPrices.map((price) => price.interval);
    if (checkoutIntervals.length === 0) policyBlockers.push("No active Razorpay-linked plan prices are available.");
    return {
      plans,
      availableIntervals,
      trial: plans.some((plan) => plan.trialAvailable)
        ? { approved: true, durationDays: BASIC_FREE_TRIAL_CATALOG.durationDays, paymentMethodRequired: false }
        : null,
      checkoutReady: providerReady && policyBlockers.length === 0 && checkoutIntervals.length > 0,
      policyBlockers: customerCheckoutBlockers(providerReady && policyBlockers.length === 0 && checkoutIntervals.length > 0),
      commercialTerms: approvedCommercialTerms(policy),
    };
  }

  private trialCatalogReady(planCode: string, catalogExists: boolean): boolean {
    return catalogExists && planCode === BASIC_FREE_TRIAL_CATALOG.planCode;
  }

  async getSubscription(organizationId: string, pagination: { limit: number; offset: number }): Promise<CustomerBillingSummaryWithAccess | null> {
    const result = await this.repository.getSubscription(organizationId, pagination);
    if (!result) return null;
    if (!result.subscription) return { ...result, subscription: null };
    let policy: CommercialPolicy = PENDING_COMMERCIAL_POLICY;
    try { policy = readCommercialPolicy(this.env); } catch { /* policy errors fail closed for paid access */ }
    const evidence = await this.repository.getEntitlementEvidence(organizationId, result.subscription.id);
    const entitlementActive = evidence ? hasEffectiveBillingEntitlement({ enforced: true, ...evidence }, policy) : false;
    const paidAccessActive = entitlementActive && evidence?.subscription?.status !== "TRIALING";
    const trialEndsAt = result.subscription.trialEndsAt;
    const trialExpired = Boolean(trialEndsAt && trialEndsAt <= new Date()) &&
      (result.subscription.status === "TRIALING" || (result.subscription.status === "EXPIRED" && !result.subscription.providerSubscriptionId));
    const paidPeriodExpired = Boolean(result.subscription.providerSubscriptionId &&
      result.subscription.currentPeriodEnd && result.subscription.currentPeriodEnd <= new Date() &&
      ["ACTIVE", "SCHEDULED_CANCELLATION", "PAST_DUE", "CANCELED", "EXPIRED"].includes(result.subscription.status ?? ""));
    const trialActive = result.subscription.status === "TRIALING" && entitlementActive && !trialExpired;
    const trialDaysRemaining = trialActive && trialEndsAt
      ? Math.max(0, Math.ceil((trialEndsAt.getTime() - Date.now()) / 86_400_000))
      : null;
    const paidAccessStatus = paidAccessActive ? "PAID_ACCESS_ACTIVE"
      : result.subscription.status === "TRIALING" ? (trialExpired ? "TRIAL_EXPIRED" : trialActive ? "TRIALING" : "TRIAL_ACCESS_UNAVAILABLE")
        : trialExpired ? "TRIAL_EXPIRED"
      : paidPeriodExpired ? "SUBSCRIPTION_EXPIRED"
      : result.subscription.status === "ACTIVE" || result.subscription.status === "SCHEDULED_CANCELLATION"
        ? result.subscription.paymentStatus === "FAILED" ? "PAYMENT_FAILED" : "PAYMENT_VERIFICATION_PENDING"
        : result.subscription.status ?? "PENDING_AUTHORIZATION";
    return {
      ...result,
      organizationPlan: paidAccessActive
        ? { ...result.organizationPlan, assignmentError: null }
        : result.organizationPlan,
      keyId: this.env.RAZORPAY_KEY_ID ?? null,
      subscription: {
        ...result.subscription,
        entitlementActive,
        paidAccessActive,
        paidAccessStatus,
        trialActive,
        trialDaysRemaining,
        ...(typeof (result.subscription as { trialWelcomeAcknowledgedAt?: Date | null }).trialWelcomeAcknowledgedAt !== "undefined"
          ? { trialWelcomeAcknowledged: Boolean((result.subscription as { trialWelcomeAcknowledgedAt?: Date | null }).trialWelcomeAcknowledgedAt) }
          : { trialWelcomeAcknowledged: false }),
      } as typeof result.subscription & {
        entitlementActive: boolean;
        paidAccessActive: boolean;
        paidAccessStatus: string;
        trialActive: boolean;
        trialDaysRemaining: number | null;
        trialWelcomeAcknowledged: boolean;
      },
    };
  }

  getCheckoutOperation(organizationId: string, operationId: string) {
    return this.repository.getCheckoutOperation(organizationId, operationId);
  }

  listPayments(organizationId: string, pagination: { limit: number; offset: number }) {
    return this.repository.listPayments(organizationId, pagination);
  }

  listInvoices(organizationId: string, pagination: { limit: number; offset: number }) {
    return this.repository.listInvoices(organizationId, pagination);
  }

  getUsage(organizationId: string) {
    // Billing remains available after expiry so the administrator can inspect
    // usage before selecting a new tier. This is a read-only snapshot; every
    // quota-increasing operation still uses the entitlement-gated guards.
    return getPlanUsage(organizationId, { billingOnlyRead: true });
  }
}
