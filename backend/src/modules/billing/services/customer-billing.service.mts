import { getPlanUsage } from "@/lib/planLimits.mts";
import {
  PENDING_COMMERCIAL_POLICY,
  commercialPolicyBlockers,
  cancellationPolicyBlockers,
  entitlementActivationPolicyBlockers,
  type CommercialPolicy,
} from "../domain/commercial-policy.mts";
import { readCommercialPolicy } from "../domain/commercial-policy-runtime.mts";
import { isRazorpayTestMode, readRazorpayConfig } from "../providers/razorpay/config.mts";
import { PrismaCustomerBillingRepository } from "../repositories/customer-billing.repository.mts";
import { hasEffectiveBillingEntitlement } from "../domain/entitlement-access.mts";
import { isLocalTestAnnualCheckoutEnabled, isLocalTestEnterpriseCheckoutEnabled, isLocalTestSandbox, localTestSandboxPolicyBlockers } from "../domain/test-sandbox-policy.mts";
import { PROPOSED_GST_18_BASIS_POINTS } from "../domain/subscription-tax.mts";

type CustomerBillingSummary = NonNullable<Awaited<ReturnType<PrismaCustomerBillingRepository["getSubscription"]>>>;
type CustomerBillingSummaryWithAccess = Omit<CustomerBillingSummary, "subscription"> & {
  keyId?: string | null;
  subscription: (NonNullable<CustomerBillingSummary["subscription"]> & { entitlementActive: boolean; paidAccessActive: boolean; paidAccessStatus: string; trialActive: boolean; trialDaysRemaining: number | null }) | null;
};

function checkoutTestGateReady(env: NodeJS.ProcessEnv): boolean {
  if (!isRazorpayTestMode(env) || env.BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED !== "true" ||
    env.BILLING_RAZORPAY_TEST_APPROVED !== "true" || !env.BILLING_RAZORPAY_TEST_APPROVAL_REF?.trim()) return false;
  try {
    const config = readRazorpayConfig(env);
    return config.mode === "razorpay_test" && config.enabled && Boolean(config.keyId);
  } catch {
    return false;
  }
}

function configuredContactSalesUrl(value: string | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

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

const SHARED_CUSTOMER_PLAN_FEATURES = [
  "featureVendorPortal", "featureRfq", "featureBidSubmission", "featureNegotiations",
  "featureBudget", "featurePurchaseOrders", "featureApprovalWorkflow", "featureAdvancedAnalytics",
  "featureEmailNotifications", "featureReminders", "featureAuditLogs", "featureRbac", "featureMfa",
];

function applyCustomerPlanPolicy<T extends {
  code: string;
  supportTier?: string | null;
  features?: Record<string, boolean>;
  limits?: Record<string, number | null>;
  procurement?: Record<string, unknown> | null;
}>(plan: T): T {
  const code = plan.code.toUpperCase();
  if (!["BASIC", "BUSINESS", "ENTERPRISE"].includes(code)) return plan;
  const enterprise = code === "ENTERPRISE";
  const features = Object.fromEntries(SHARED_CUSTOMER_PLAN_FEATURES.map((key) => [key, true]));
  return {
    ...plan,
    supportTier: null,
    features: {
      ...plan.features,
      ...features,
      featureWhiteLabel: enterprise && plan.features?.featureWhiteLabel === true,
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
      this.repository.listCurrentPlans(organizationId, { code: policy.trialCatalog.code, version: policy.trialCatalog.version }),
      this.getSubscription(organizationId, { limit: 1, offset: 0 }),
    ]);
    const entitledSubscription = subscriptionSummary?.subscription?.entitlementActive ? subscriptionSummary.subscription : null;
    const currentPlanCode = entitledSubscription?.planCode ?? configured.currentPlanCode;
    const currentPlanInterval = entitledSubscription?.interval ?? null;
    const sandbox = this.sandboxEnabled();
    const testGateReady = checkoutTestGateReady(this.env);
    const policyReady = sandbox ? localTestSandboxPolicyBlockers(policy).length === 0 : commercialPolicyBlockers(policy).length === 0;
    const activationBlockers = sandbox && policy.entitlementActivation.decisionRef === "LOCAL_TEST_SANDBOX_ENTITLEMENT_ACTIVATION_ONLY"
      ? [] : entitlementActivationPolicyBlockers(policy);
    if (this.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED !== "true") activationBlockers.push("BILLING_ENTITLEMENT_BRIDGE_ENABLED is not true");
    const checkoutAvailable = (sandbox || this.taxInvoicePathReady) && testGateReady && await this.manualTestCheckoutEnabled() && policyReady && activationBlockers.length === 0 && configured.hasBillingCustomer;
    const contactSalesUrl = configuredContactSalesUrl(this.env.BILLING_ENTERPRISE_CONTACT_SALES_URL);
    const enterpriseTestCheckout = sandbox && isLocalTestEnterpriseCheckoutEnabled(this.env);
    const annualTestCheckout = sandbox && isLocalTestAnnualCheckoutEnabled(this.env);
    const plans = configured.plans.map((rawPlan) => {
      const plan = applyCustomerPlanPolicy(rawPlan);
        const enterpriseContactSalesOnly = plan.code === "ENTERPRISE" && policy.enterpriseSelfService.enabled !== true && !enterpriseTestCheckout;
        const prices = plan.prices.flatMap((price) => {
          const policyPrice = policy.prices.find((candidate) => candidate.approved && candidate.approvalRef &&
            candidate.planCode === plan.code && candidate.interval === price.interval &&
            candidate.currency === price.currency && candidate.amountMinor === price.amountMinor &&
            candidate.razorpayPlanId === price.razorpayPlanId);
          const taxRateBasisPoints = policy.tax.approved && policy.tax.pricingMode === "INCLUSIVE" && policy.tax.decisionRef
            ? PROPOSED_GST_18_BASIS_POINTS : null;
          const sandboxPriceEligible = !sandbox
            || (["BASIC", "BUSINESS"].includes(plan.code) && (price.interval === "MONTH" || (annualTestCheckout && price.interval === "YEAR")))
            || (enterpriseTestCheckout && plan.code === "ENTERPRISE" && ["MONTH", "YEAR"].includes(price.interval));
          return policyPrice ? [{
            interval: price.interval,
            currency: price.currency,
            amountMinor: price.amountMinor,
            razorpayPlanId: price.razorpayPlanId,
            checkoutAvailable: checkoutAvailable && !enterpriseContactSalesOnly && sandboxPriceEligible,
            taxRateBasisPoints,
            taxInclusive: taxRateBasisPoints != null,
          }] : [];
        });
        return {
          code: plan.code,
          name: plan.name,
          description: plan.description,
          trialDurationDays: plan.trialDurationDays,
          current: plan.code === currentPlanCode,
          trialAvailable: policy.trial.approved && Boolean(policy.trial.decisionRef) && policy.trial.enabled === true &&
            policy.trial.durationDays != null && policy.trial.perOrganizationLimit != null &&
            policy.trial.paymentMethodRequired === false && policy.trial.postExpiryBehavior === "SUSPEND" &&
            entitlementActivationPolicyBlockers(policy).length === 0 && this.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED === "true" &&
      this.trialCatalogReady(policy, plan.code, plan.trialCatalogAvailable),
          features: plan.features,
          limits: plan.limits,
          procurement: plan.procurement,
          prices,
          priceApprovalStatus: prices.length ? "APPROVED" : "PENDING_APPROVAL",
          contactSales: plan.code === "ENTERPRISE" ? (enterpriseContactSalesOnly || (plan.salesAssisted && prices.length === 0)) : plan.salesAssisted && prices.length === 0,
          contactSalesAvailable: plan.code === "ENTERPRISE",
          enterpriseCheckoutMode: plan.code === "ENTERPRISE"
            ? (policy.enterpriseSelfService.enabled === true ? "POLICY_APPROVED" : enterpriseTestCheckout ? "TEST_MODE_FLAG" : "CONTACT_SALES_ONLY")
            : null,
          contactSalesUrl: plan.code === "ENTERPRISE" ? ((enterpriseContactSalesOnly || (plan.salesAssisted && prices.length === 0)) ? contactSalesUrl : null) : (plan.salesAssisted && prices.length === 0 ? contactSalesUrl : null),
        };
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
      trial: policy.trial.approved && policy.trial.enabled === true && policy.trial.durationDays != null
        ? { approved: true, durationDays: policy.trial.durationDays, paymentMethodRequired: policy.trial.paymentMethodRequired }
        : null,
      policyBlockers: customerCheckoutBlockers(checkoutAvailable),
      commercialTerms: approvedCommercialTerms(policy),
      plans,
    };
  }

  async listPublicPlans() {
    let policy: CommercialPolicy = PENDING_COMMERCIAL_POLICY;
    try { policy = readCommercialPolicy(this.env); } catch { /* invalid configuration stays unpublished */ }
    const configured = await this.repository.listPublicPlans({ code: policy.trialCatalog.code, version: policy.trialCatalog.version });
    const sandbox = this.sandboxEnabled();
    const policyBlockers = sandbox
      ? localTestSandboxPolicyBlockers(policy)
      : [...commercialPolicyBlockers(policy), ...entitlementActivationPolicyBlockers(policy)];
    if (this.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED !== "true") policyBlockers.push("BILLING_ENTITLEMENT_BRIDGE_ENABLED is not true");
    const providerReady = (sandbox || this.taxInvoicePathReady) && checkoutTestGateReady(this.env) && await this.manualTestCheckoutEnabled();
    const contactSalesUrl = configuredContactSalesUrl(this.env.BILLING_ENTERPRISE_CONTACT_SALES_URL);
    const plans = configured.plans.map((rawPlan) => {
      const plan = applyCustomerPlanPolicy(rawPlan);
      const enterpriseContactSalesOnly = plan.code === "ENTERPRISE" && policy.enterpriseSelfService.enabled !== true;
      const prices = (plan.prices ?? []).flatMap((price) => {
        const approved = policy.prices.some((candidate) => candidate.approved && candidate.approvalRef &&
          candidate.planCode === plan.code && candidate.interval === price.interval &&
          candidate.currency === price.currency && candidate.amountMinor === price.amountMinor &&
          candidate.razorpayPlanId === price.razorpayPlanId);
        const taxRateBasisPoints = policy.tax.approved && policy.tax.pricingMode === "INCLUSIVE" && policy.tax.decisionRef
          ? PROPOSED_GST_18_BASIS_POINTS : null;
        return approved ? [{ interval: price.interval, currency: price.currency, amountMinor: price.amountMinor,
          taxRateBasisPoints,
          taxInclusive: taxRateBasisPoints != null,
          ...(sandbox ? { checkoutEligible: ["BASIC", "BUSINESS"].includes(plan.code) && price.interval === "MONTH" } : {}) }] : [];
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
        trialAvailable: policy.trial.approved && Boolean(policy.trial.decisionRef) && policy.trial.enabled === true &&
          policy.trial.durationDays != null && policy.trial.perOrganizationLimit != null &&
          policy.trial.paymentMethodRequired === false && policy.trial.postExpiryBehavior === "SUSPEND" &&
          entitlementActivationPolicyBlockers(policy).length === 0 && this.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED === "true" &&
            this.trialCatalogReady(policy, plan.code, plan.trialCatalogAvailable),
        prices,
        priceApprovalStatus: prices.length ? "APPROVED" : "PENDING_APPROVAL",
        planDefinitionConfigured: true,
        contactSales: plan.code === "ENTERPRISE" ? (enterpriseContactSalesOnly || (plan.salesAssisted && prices.length === 0)) : plan.salesAssisted,
        contactSalesUrl: plan.code === "ENTERPRISE" ? ((enterpriseContactSalesOnly || (plan.salesAssisted && prices.length === 0)) ? contactSalesUrl : null) : (plan.salesAssisted ? contactSalesUrl : null),
      };
    });
    const availableIntervals = [...new Set(plans.flatMap((plan) => plan.prices.map((price) => price.interval)))];
    const approvedIntervals = [...new Set(plans.flatMap((plan) => plan.prices.map((price) => price.interval)))];
    if (approvedIntervals.length === 0) policyBlockers.push("no approved prices exist for the published BID MI plans");
    return {
      plans,
      availableIntervals,
      trial: policy.trial.approved && policy.trial.decisionRef && policy.trial.enabled === true && policy.trial.durationDays != null
        ? { approved: true, durationDays: policy.trial.durationDays, paymentMethodRequired: policy.trial.paymentMethodRequired }
        : null,
      checkoutReady: providerReady && policyBlockers.length === 0 && availableIntervals.length > 0,
      policyBlockers: customerCheckoutBlockers(providerReady && policyBlockers.length === 0 && availableIntervals.length > 0),
      commercialTerms: approvedCommercialTerms(policy),
    };
  }

  private trialCatalogReady(policy: CommercialPolicy, planCode: string, catalogExists: boolean): boolean {
    const catalog = policy.trialCatalog;
    return catalogExists && this.env.BILLING_TRIAL_CATALOG_ENABLED === "true" && catalog.approved && Boolean(catalog.decisionRef) &&
      catalog.enabled === true && catalog.planCode === "BASIC" && planCode === "BASIC" &&
      catalog.decoupledFromPaidPricing === true && Boolean(catalog.decouplingDecisionRef) && Boolean(catalog.code) && Boolean(catalog.version) &&
      policy.trial.durationDays === 30 && policy.trial.perOrganizationLimit === 1 &&
      policy.trial.paymentMethodRequired === false && policy.trial.postExpiryBehavior === "SUSPEND";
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
    const trialActive = result.subscription.status === "TRIALING" && entitlementActive && !trialExpired;
    const trialDaysRemaining = trialActive && trialEndsAt
      ? Math.max(0, Math.ceil((trialEndsAt.getTime() - Date.now()) / 86_400_000))
      : null;
    const paidAccessStatus = paidAccessActive ? "PAID_ACCESS_ACTIVE"
      : result.subscription.status === "TRIALING" ? (trialExpired ? "TRIAL_EXPIRED" : trialActive ? "TRIALING" : "TRIAL_ACCESS_UNAVAILABLE")
        : trialExpired ? "TRIAL_EXPIRED"
      : result.subscription.status === "ACTIVE" || result.subscription.status === "SCHEDULED_CANCELLATION"
        ? result.subscription.paymentStatus === "FAILED" ? "PAYMENT_FAILED" : "PAYMENT_VERIFICATION_PENDING"
        : result.subscription.status ?? "PENDING_AUTHORIZATION";
    return {
      ...result,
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
    // Reuse the existing entitlement/quota service instead of calculating duplicate usage.
    return getPlanUsage(organizationId);
  }
}
