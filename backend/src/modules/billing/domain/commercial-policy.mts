import { z } from "zod";

const nonPlaceholderReference = z.string().trim().min(1).refine(
  (value) => !/(?:REPLACE[_\s-]*WITH|PLACEHOLDER|EXAMPLE|TODO|TBD|<|>)/i.test(value),
  "must be a concrete approval reference, not a placeholder",
);

const approvalGate = z.object({ approved: z.boolean(), decisionRef: nonPlaceholderReference.nullable() });

export const CommercialPolicySchema = z.object({
  checkoutEnabled: z.boolean().default(false),
  prices: z.array(z.object({
    planCode: z.string().trim().min(1),
    interval: z.enum(["MONTH", "YEAR"]),
    currency: z.string().regex(/^[A-Z]{3}$/),
    amountMinor: z.number().int().positive(),
    razorpayPlanId: z.string().trim().min(1),
    approved: z.boolean(),
    approvalRef: nonPlaceholderReference.nullable(),
  })).default([]),
  intervals: approvalGate,
  subscriptionTerm: approvalGate.extend({
    cycleCounts: z.object({
      MONTH: z.number().int().min(1).max(1200).nullable(),
      YEAR: z.number().int().min(1).max(100).nullable(),
    }),
  }),
  trial: approvalGate.extend({
    policyVersion: nonPlaceholderReference.nullable().optional(),
    enabled: z.boolean().nullable(),
    durationDays: z.number().int().positive().nullable(),
    perOrganizationLimit: z.number().int().positive().nullable(),
    paymentMethodRequired: z.boolean().nullable(),
    postExpiryBehavior: z.enum(["READ_ONLY", "SUSPEND", "OTHER"]).nullable(),
  }),
  trialCatalog: approvalGate.extend({
    enabled: z.boolean().nullable().default(null),
    code: nonPlaceholderReference.nullable().default(null),
    version: z.number().int().positive().nullable().default(null),
    planCode: z.literal("BASIC").nullable().default(null),
    decoupledFromPaidPricing: z.boolean().nullable().default(null),
    decouplingDecisionRef: nonPlaceholderReference.nullable().default(null),
  }).default({ approved: false, decisionRef: null, enabled: null, code: null, version: null, planCode: null, decoupledFromPaidPricing: null, decouplingDecisionRef: null }),
  renewal: approvalGate.extend({
    retryAfterDays: z.array(z.number().int().nonnegative()).nullable(),
    gracePeriodDays: z.number().int().nonnegative().nullable(),
    restriction: z.enum(["NONE", "READ_ONLY", "SUSPEND", "OTHER"]).nullable(),
  }),
  cancellation: approvalGate.extend({
    effectiveTiming: z.enum(["IMMEDIATE", "PERIOD_END", "OTHER"]).nullable(),
    reactivationAllowed: z.boolean().nullable(),
    retentionDays: z.number().int().nonnegative().nullable(),
    retentionMode: z.enum(["FIXED_DAYS", "SEPARATE_POLICY"]).nullable().default(null),
    retentionPolicyRef: nonPlaceholderReference.nullable().default(null),
  }),
  tax: approvalGate.extend({
    pricingMode: z.enum(["INCLUSIVE", "EXCLUSIVE", "OTHER"]).nullable(),
    placeOfSupplyRule: z.string().trim().min(1).nullable(),
    taxRateSource: z.string().trim().min(1).nullable(),
    complianceReference: z.string().trim().min(1).nullable(),
  }),
  invoice: approvalGate.extend({
    issuer: z.string().trim().min(1).nullable(),
    authoritativeDocument: z.enum(["APPLICATION", "RAZORPAY", "OTHER"]).nullable(),
    numberingPolicy: z.string().trim().min(1).nullable(),
    complianceReference: z.string().trim().min(1).nullable(),
  }),
  planChanges: approvalGate.extend({
    enabled: z.boolean().nullable().default(null),
    effectiveTiming: z.enum(["IMMEDIATE", "PERIOD_END", "OTHER"]).nullable(),
    prorationTreatment: z.enum(["NONE", "PROVIDER_MANAGED", "OTHER"]).nullable(),
    overQuotaHandling: z.enum(["BLOCK", "ALLOW_EXISTING_ONLY", "OTHER"]).nullable(),
  }),
  enterpriseSelfService: approvalGate.extend({ enabled: z.boolean().nullable() }),
  entitlementActivation: approvalGate.extend({ enabled: z.boolean().nullable() }),
  legacyOrganizationMapping: approvalGate,
});

export type CommercialPolicy = z.infer<typeof CommercialPolicySchema>;

/** Safe Phase 1 default: no price, trial, tax, invoice, or legacy mapping is approved. */
export const PENDING_COMMERCIAL_POLICY: CommercialPolicy = {
  checkoutEnabled: false,
  prices: [],
  intervals: { approved: false, decisionRef: null },
  subscriptionTerm: { approved: false, decisionRef: null, cycleCounts: { MONTH: null, YEAR: null } },
  trial: {
    approved: false, decisionRef: null, policyVersion: null, enabled: null, durationDays: null,
    perOrganizationLimit: null, paymentMethodRequired: null, postExpiryBehavior: null,
  },
  trialCatalog: { approved: false, decisionRef: null, enabled: null, code: null, version: null, planCode: null, decoupledFromPaidPricing: null, decouplingDecisionRef: null },
  renewal: {
    approved: false, decisionRef: null, retryAfterDays: null, gracePeriodDays: null, restriction: null,
  },
  cancellation: {
    approved: false, decisionRef: null, effectiveTiming: null,
    reactivationAllowed: null, retentionDays: null, retentionMode: null, retentionPolicyRef: null,
  },
  tax: {
    approved: false, decisionRef: null, pricingMode: null,
    placeOfSupplyRule: null, taxRateSource: null, complianceReference: null,
  },
  invoice: {
    approved: false, decisionRef: null, issuer: null,
    authoritativeDocument: null, numberingPolicy: null, complianceReference: null,
  },
  planChanges: { approved: false, decisionRef: null, enabled: null, effectiveTiming: null, prorationTreatment: null, overQuotaHandling: null },
  enterpriseSelfService: { approved: false, decisionRef: null, enabled: null },
  entitlementActivation: { approved: false, decisionRef: null, enabled: null },
  legacyOrganizationMapping: { approved: false, decisionRef: null },
};

const REQUIRED_APPROVALS = ["intervals", "subscriptionTerm", "trial", "renewal", "cancellation", "tax", "invoice"] as const;

export function commercialPolicyBlockers(policy: CommercialPolicy): string[] {
  const blockers: string[] = [];
  for (const section of REQUIRED_APPROVALS) {
    if (!policy[section].approved || !policy[section].decisionRef) blockers.push(`${section} approval is pending`);
  }
  if (policy.intervals.approved && policy.intervals.decisionRef && policy.prices.length === 0) {
    blockers.push("no approved billing intervals are configured");
  }
  if (policy.subscriptionTerm.approved && policy.subscriptionTerm.decisionRef) {
    const usedIntervals = [...new Set(policy.prices.filter((price) => price.approved && price.approvalRef).map((price) => price.interval))];
    if (usedIntervals.some((interval) => policy.subscriptionTerm.cycleCounts[interval] == null)) {
      blockers.push("approved recurring cycle count is missing for a priced interval");
    }
  }
  if (!policy.checkoutEnabled) blockers.push("checkout is disabled");
  const approvedPrices = policy.prices.filter((price) => price.approved && price.approvalRef);
  if (approvedPrices.length === 0) blockers.push("no approved plan prices are configured");
  if (policy.trial.approved && policy.trial.decisionRef && policy.trial.enabled == null) blockers.push("trial enablement decision is missing");
  if (policy.trial.enabled === true && (
    policy.trial.durationDays == null || policy.trial.perOrganizationLimit == null ||
    policy.trial.paymentMethodRequired == null || policy.trial.postExpiryBehavior == null
  )) blockers.push("trial configuration is incomplete");
  if (policy.renewal.approved && policy.renewal.decisionRef && (
    policy.renewal.retryAfterDays == null || policy.renewal.gracePeriodDays == null || policy.renewal.restriction == null
  )) blockers.push("renewal configuration is incomplete");
  if (policy.cancellation.approved && policy.cancellation.decisionRef && (
    policy.cancellation.effectiveTiming == null || policy.cancellation.reactivationAllowed == null
  )) blockers.push("cancellation configuration is incomplete");
  if (policy.cancellation.approved && policy.cancellation.decisionRef && !retentionPolicyConfigured(policy.cancellation)) {
    blockers.push("cancellation retention policy reference or fixed duration is missing");
  }
  if (policy.tax.approved && policy.tax.decisionRef && (
    policy.tax.pricingMode == null || policy.tax.placeOfSupplyRule == null ||
    policy.tax.taxRateSource == null || policy.tax.complianceReference == null
  )) blockers.push("tax configuration is incomplete");
  if (policy.invoice.approved && policy.invoice.decisionRef && (
    policy.invoice.issuer == null || policy.invoice.authoritativeDocument == null ||
    policy.invoice.numberingPolicy == null || policy.invoice.complianceReference == null
  )) blockers.push("invoice configuration is incomplete");
  return blockers;
}

/** Price amounts and Razorpay IDs are owned by active database plan-price versions.
 * Keep policy gates for terms, tax, invoice and lifecycle, while checking recurring
 * interval counts against the catalog the administrator actually configured. */
export function commercialPolicyBlockersForCatalog(
  policy: CommercialPolicy,
  catalogPrices: ReadonlyArray<{ interval: "MONTH" | "YEAR" }>,
): string[] {
  const priceOnlyBlockers = new Set([
    "no approved billing intervals are configured",
    "approved recurring cycle count is missing for a priced interval",
    "no approved plan prices are configured",
  ]);
  const blockers = commercialPolicyBlockers(policy).filter((blocker) => !priceOnlyBlockers.has(blocker));
  const intervals = new Set(catalogPrices.map((price) => price.interval));
  if (!catalogPrices.length) blockers.push("no active plan prices are configured for provider checkout");
  if (policy.subscriptionTerm.approved && policy.subscriptionTerm.decisionRef &&
      [...intervals].some((interval) => policy.subscriptionTerm.cycleCounts[interval] == null)) {
    blockers.push("a recurring cycle count is missing for an active catalog interval");
  }
  return blockers;
}

export function cancellationPolicyBlockers(policy: CommercialPolicy): string[] {
  if (!policy.cancellation.approved || !policy.cancellation.decisionRef) return ["cancellation approval is pending"];
  if (!policy.cancellation.effectiveTiming || policy.cancellation.effectiveTiming === "OTHER") return ["cancellation effective timing is not configured"];
  if (policy.cancellation.reactivationAllowed == null || !retentionPolicyConfigured(policy.cancellation)) return ["cancellation retention policy is incomplete"];
  return [];
}

function retentionPolicyConfigured(cancellation: CommercialPolicy["cancellation"]): boolean {
  if (cancellation.retentionMode === "FIXED_DAYS") return cancellation.retentionDays != null && cancellation.retentionPolicyRef == null;
  if (cancellation.retentionMode === "SEPARATE_POLICY") return cancellation.retentionDays == null;
  // Legacy finite-day policies remain valid during migration to the explicit mode.
  return cancellation.retentionMode == null && cancellation.retentionDays != null && cancellation.retentionPolicyRef == null;
}

export function renewalPolicyBlockers(policy: CommercialPolicy): string[] {
  if (!policy.renewal.approved || !policy.renewal.decisionRef) return ["renewal policy approval is pending"];
  if (policy.renewal.retryAfterDays == null || policy.renewal.gracePeriodDays == null || policy.renewal.restriction == null) return ["renewal policy is incomplete"];
  return [];
}

/** Finance approvals required before a verified renewal may restore paid access. */
export function financeTaxInvoicePolicyBlockers(policy: CommercialPolicy): string[] {
  const blockers: string[] = [];
  if (!policy.tax.approved || !policy.tax.decisionRef) blockers.push("tax approval is pending");
  else if (!policy.tax.pricingMode || policy.tax.pricingMode === "OTHER" || !policy.tax.placeOfSupplyRule ||
    !policy.tax.taxRateSource || !policy.tax.complianceReference) blockers.push("tax configuration is incomplete or unsupported");

  if (!policy.invoice.approved || !policy.invoice.decisionRef) blockers.push("invoice approval is pending");
  else if (!policy.invoice.issuer || policy.invoice.authoritativeDocument !== "APPLICATION" ||
    !policy.invoice.numberingPolicy || !policy.invoice.complianceReference) blockers.push("invoice configuration is incomplete or unsupported");
  return blockers;
}

export function renewalEntitlementRecoveryBlockers(policy: CommercialPolicy, invoicePathReady: boolean): string[] {
  return [
    ...renewalPolicyBlockers(policy),
    ...financeTaxInvoicePolicyBlockers(policy),
    ...(!invoicePathReady ? ["approved invoice issuance path is not ready"] : []),
  ];
}

export function planChangePolicyBlockers(policy: CommercialPolicy): string[] {
  if (!policy.planChanges.approved || !policy.planChanges.decisionRef) return ["plan-change approval is pending"];
  if (policy.planChanges.enabled === false) return [];
  if (!policy.planChanges.effectiveTiming || policy.planChanges.effectiveTiming === "OTHER" ||
    !policy.planChanges.prorationTreatment || policy.planChanges.prorationTreatment === "OTHER" ||
    !policy.planChanges.overQuotaHandling || policy.planChanges.overQuotaHandling === "OTHER") return ["plan-change policy is incomplete"];
  return [];
}

export function entitlementActivationPolicyBlockers(policy: CommercialPolicy): string[] {
  if (!policy.entitlementActivation.approved || !policy.entitlementActivation.decisionRef || policy.entitlementActivation.enabled !== true) {
    return ["entitlement activation bridge is disabled or unapproved"];
  }
  return [];
}

export function assertCommercialPolicyReady(policy: CommercialPolicy): void {
  const blockers = commercialPolicyBlockers(policy);
  if (blockers.length) throw new Error(`Billing checkout is blocked: ${blockers.join("; ")}`);
}
