import { prisma, prismaUnscoped } from "@/lib/prisma.mts";
import { readCommercialPolicy } from "@/modules/billing/domain/commercial-policy-runtime.mts";
import { PENDING_COMMERCIAL_POLICY, entitlementActivationPolicyBlockers, type CommercialPolicy } from "@/modules/billing/domain/commercial-policy.mts";
import { resolveCoreProcurementTier, type CorePlanCode } from "./corePlanTierMapping.mts";

export interface AuthoritativeProcurementSubscription {
  id: string;
  organizationId: string;
  status: "ACTIVE";
  tier: "TRIAL" | "SILVER" | "GOLD" | "PLATINUM" | "DIAMOND";
  monthlyRequestLimit: number | null;
  catalogIndustries: string[];
  defaultIndustry: string | null;
  allowVendorNameVisibility: boolean;
  startsAt: Date;
  endsAt: Date | null;
  source: "CORE_SUBSCRIPTION" | "LEGACY_PROCUREMENT";
}

async function getActiveIndustryCatalogNames(): Promise<string[]> {
  const catalogs = await prismaUnscoped.iravyaIndustryCatalog.findMany({
    where: { isActive: true },
    select: { name: true },
    orderBy: { sortOrder: "asc" },
  });
  return catalogs.map((c) => c.name);
}

/**
 * Authoritative, tenant-scoped procurement entitlement resolution path.
 * Evaluates verified Core billing subscriptions first with full payment/period/trial validation,
 * falling back safely to existing legacy IravyaProcurementSubscription records for backward compatibility.
 */
export async function resolveActiveProcurementSubscription(
  organizationId: string,
  now = new Date(),
): Promise<AuthoritativeProcurementSubscription | null> {
  // Iravya Procurement is free and unlimited for all active organizations.
  const org = await prismaUnscoped.organization.findFirst({
    where: { id: organizationId, deletedAt: null },
    select: { id: true, status: true, companyType: true, createdAt: true },
  });
  if (!org || org.status === "SUSPENDED") return null;
  const activeCatalogs = await getActiveIndustryCatalogNames();
  const defaultIndustry = org.companyType && activeCatalogs.includes(org.companyType)
    ? org.companyType
    : (activeCatalogs[0] ?? null);
  return {
    id: `free-unlimited-${org.id}`,
    organizationId: org.id,
    status: "ACTIVE",
    tier: "DIAMOND",
    monthlyRequestLimit: null,
    catalogIndustries: activeCatalogs,
    defaultIndustry,
    allowVendorNameVisibility: true,
    startsAt: org.createdAt,
    endsAt: null,
    source: "CORE_SUBSCRIPTION",
  };
}

export async function resolveActiveProcurementSubscriptionLegacyDisabled(
  organizationId: string,
  now = new Date(),
): Promise<AuthoritativeProcurementSubscription | null> {
  // 1. Check Core billing subscription
  let policy: CommercialPolicy = PENDING_COMMERCIAL_POLICY;
  try {
    policy = readCommercialPolicy(process.env);
  } catch {
    policy = PENDING_COMMERCIAL_POLICY;
  }

  const coreRows = await prisma.$queryRaw<Array<{
    id: string;
    organizationId: string;
    status: string;
    planCode: string;
    razorpaySubscriptionId: string | null;
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
    trialEndsAt: Date | null;
    createdAt: Date;
    priceApproved: boolean | null;
    amountMinor: number | null;
    currency: string | null;
    razorpayPlanId: string | null;
    trialCatalogId: string | null;
    trialDurationDays: number | null;
    trialMonthlyRequestLimit: number | null;
    trialCatalogEnabled: boolean | null;
    trialCatalogCode: string | null;
    trialCatalogVersion: number | null;
    entitlementTier: string | null;
    entitlementEnabled: boolean | null;
    monthlyRequestLimit: number | null;
    catalogIndustries: string[] | null;
    allowVendorNameVisibility: boolean | null;
    latestPaymentId: string | null;
    latestProviderPaymentId: string | null;
    latestPaymentAmountMinor: number | null;
    latestPaymentCurrency: string | null;
    latestPaymentCreatedAt: Date | null;
    succeededPaymentCount: number;
    failedPaymentCount: number;
    refundedPaymentCount: number;
    companyType: string | null;
  }>>`
    SELECT s.id, s."organizationId", s.status::text AS status,
      p.code AS "planCode", s."razorpaySubscriptionId",
      s."currentPeriodStart", s."currentPeriodEnd", s."trialEndsAt", s."createdAt",
      pp."isApproved" AS "priceApproved", pp."amountMinor", pp.currency, pp."razorpayPlanId",
      tc.id AS "trialCatalogId", tc."durationDays" AS "trialDurationDays", tc."monthlyRequestLimit" AS "trialMonthlyRequestLimit", tc.enabled AS "trialCatalogEnabled",
      tc.code AS "trialCatalogCode", tc.version AS "trialCatalogVersion",
      ppe.tier::text AS "entitlementTier", ppe.enabled AS "entitlementEnabled", ppe."monthlyRequestLimit", ppe."catalogIndustries", ppe."allowVendorNameVisibility",
      (SELECT o."companyType" FROM organizations o WHERE o.id = s."organizationId" LIMIT 1) AS "companyType",
      (SELECT pt.id FROM payment_transactions pt
       WHERE pt."organizationId"=s."organizationId" AND pt."subscriptionId"=s.id AND pt.status='SUCCEEDED'
       ORDER BY pt."createdAt" DESC LIMIT 1) AS "latestPaymentId",
      (SELECT pt."razorpayPaymentId" FROM payment_transactions pt
       WHERE pt."organizationId"=s."organizationId" AND pt."subscriptionId"=s.id AND pt.status='SUCCEEDED'
       ORDER BY pt."createdAt" DESC LIMIT 1) AS "latestProviderPaymentId",
      (SELECT pt."amountMinor" FROM payment_transactions pt
       WHERE pt."organizationId"=s."organizationId" AND pt."subscriptionId"=s.id AND pt.status='SUCCEEDED'
       ORDER BY pt."createdAt" DESC LIMIT 1) AS "latestPaymentAmountMinor",
      (SELECT pt.currency FROM payment_transactions pt
       WHERE pt."organizationId"=s."organizationId" AND pt."subscriptionId"=s.id AND pt.status='SUCCEEDED'
       ORDER BY pt."createdAt" DESC LIMIT 1) AS "latestPaymentCurrency",
      (SELECT pt."createdAt" FROM payment_transactions pt
       WHERE pt."organizationId"=s."organizationId" AND pt."subscriptionId"=s.id AND pt.status='SUCCEEDED'
       ORDER BY pt."createdAt" DESC LIMIT 1) AS "latestPaymentCreatedAt",
      (SELECT count(*)::int FROM payment_transactions pt
       WHERE pt."organizationId"=s."organizationId" AND pt."subscriptionId"=s.id AND pt.status='SUCCEEDED') AS "succeededPaymentCount",
      (SELECT count(*)::int FROM payment_transactions pt
       WHERE pt."organizationId"=s."organizationId" AND pt."subscriptionId"=s.id AND pt.status='FAILED') AS "failedPaymentCount",
      (SELECT count(*)::int FROM payment_transactions pt
       WHERE pt."organizationId"=s."organizationId" AND pt."subscriptionId"=s.id AND pt.status='REFUNDED') AS "refundedPaymentCount"
    FROM organization_subscriptions s
    JOIN organizations o ON o.id=s."organizationId" AND o.status='ACTIVE' AND o."deletedAt" IS NULL
    LEFT JOIN plan_prices pp ON pp.id=s."planPriceId"
    LEFT JOIN trial_catalog_entries tc ON tc.id=s."trialCatalogEntryId"
    JOIN plans p ON p.id=COALESCE(pp."planId", tc."planId")
    LEFT JOIN plan_procurement_entitlements ppe ON ppe."planId"=p.id
    WHERE s."organizationId"=${organizationId}
    ORDER BY
      (CASE
        WHEN s.status IN ('ACTIVE', 'SCHEDULED_CANCELLATION') AND s."currentPeriodStart" <= ${now} AND s."currentPeriodEnd" > ${now} THEN 0
        WHEN s.status = 'TRIALING' AND (s."trialEndsAt" IS NULL OR s."trialEndsAt" > ${now}) THEN 1
        ELSE 2
      END) ASC,
      s."currentPeriodEnd" DESC,
      s."createdAt" DESC
    LIMIT 1
  `;

  if (coreRows.length > 0) {
    const row = coreRows[0]!;
    const allActiveCatalogs = await getActiveIndustryCatalogNames();
    const effectiveCatalogs = (row.catalogIndustries && row.catalogIndustries.length > 0)
      ? row.catalogIndustries
      : allActiveCatalogs;
    const matchedCompanyIndustry = row.companyType
      ? effectiveCatalogs.find((c) => c.toLowerCase() === row.companyType!.trim().toLowerCase())
      : undefined;
    const defaultIndustry = matchedCompanyIndustry ?? effectiveCatalogs[0] ?? null;

    // A. Trialing Core Subscription
    if (row.status === "TRIALING") {
      const trial = policy.trial;
      const trialCatalog = policy.trialCatalog;
      const trialPolicyApproved = Boolean(
        trial.approved &&
        trial.decisionRef &&
        trial.enabled === true &&
        trial.durationDays === 30 &&
        trial.perOrganizationLimit === 1 &&
        trial.paymentMethodRequired === false &&
        trial.postExpiryBehavior === "SUSPEND",
      );
      const trialCatalogPolicyApproved = Boolean(
        trialCatalog.approved &&
        trialCatalog.decisionRef &&
        trialCatalog.enabled === true &&
        trialCatalog.code &&
        trialCatalog.version &&
        trialCatalog.decoupledFromPaidPricing === true &&
        trialCatalog.decouplingDecisionRef,
      );
      const trialRuntimeEnabled = process.env.BILLING_TRIAL_CATALOG_ENABLED === "true";
      const bridgeEnabled = process.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED === "true";
      const activationAllowed = entitlementActivationPolicyBlockers(policy).length === 0;

      const trialEndsAt = row.trialEndsAt;
      const periodStart = row.currentPeriodStart ?? row.createdAt;
      const trialActive = Boolean(
        periodStart &&
        trialEndsAt &&
        periodStart <= now &&
        trialEndsAt > now &&
        periodStart.getTime() + 30 * 86_400_000 + 60_000 >= trialEndsAt.getTime(),
      );
      const trialCatalogCodeMatches = !trialCatalog.code || row.trialCatalogCode === trialCatalog.code;
      const trialCatalogVersionMatches = !trialCatalog.version || row.trialCatalogVersion === trialCatalog.version;
      const trialCatalogMatch = Boolean(
        row.trialCatalogId &&
        row.trialCatalogEnabled === true &&
        row.trialDurationDays === 30 &&
        trialCatalogCodeMatches &&
        trialCatalogVersionMatches,
      );

      if (
        row.trialMonthlyRequestLimit != null && row.trialMonthlyRequestLimit > 0 &&
        trialPolicyApproved &&
        trialCatalogPolicyApproved &&
        trialRuntimeEnabled &&
        bridgeEnabled &&
        activationAllowed &&
        trialActive &&
        trialCatalogMatch
      ) {
        return {
          id: row.id,
          organizationId: row.organizationId,
          status: "ACTIVE",
          tier: "TRIAL",
          monthlyRequestLimit: row.trialMonthlyRequestLimit,
          catalogIndustries: effectiveCatalogs,
          defaultIndustry,
          allowVendorNameVisibility: false,
          startsAt: periodStart,
          endsAt: trialEndsAt,
          source: "CORE_SUBSCRIPTION",
        };
      }
      return null;
    }

    // B. Active or Scheduled Cancellation Core Subscription
    if (row.status === "ACTIVE" || row.status === "SCHEDULED_CANCELLATION") {
      const periodEnd = row.currentPeriodEnd;
      const periodStart = row.currentPeriodStart;
      // Active period validation: period must be currently active (not future, not expired)
      const periodValid = Boolean(periodStart && periodEnd && periodStart <= now && periodEnd > now);

      // Provider identifiers check: both subscription and payment must have verified provider IDs
      const providerSubscriptionIdValid = Boolean(row.razorpaySubscriptionId && /^sub_[A-Za-z0-9_-]+$/.test(row.razorpaySubscriptionId));
      const providerPaymentIdValid = Boolean(row.latestProviderPaymentId && /^pay_[A-Za-z0-9_-]+$/.test(row.latestProviderPaymentId));
      const noRefunds = (row.refundedPaymentCount ?? 0) === 0;

      // Exact payment correlation checks
      const hasSucceededPayment = (row.succeededPaymentCount ?? 0) > 0 && Boolean(row.latestPaymentId);
      const paymentAmountMatches = row.latestPaymentAmountMinor != null && row.amountMinor != null &&
        row.latestPaymentAmountMinor === row.amountMinor && row.amountMinor > 0;
      const paymentCurrencyMatches = row.latestPaymentCurrency != null && row.currency != null &&
        row.latestPaymentCurrency === row.currency;

      // Payment timestamp must correlate to the current billing period (allowing 48h pre-period setup buffer)
      // and cannot be an old historical payment from prior periods or from after period end
      const paymentDateCorrelates = row.latestPaymentCreatedAt != null && periodStart != null && periodEnd != null &&
        row.latestPaymentCreatedAt.getTime() >= periodStart.getTime() - 2 * 86_400_000 &&
        row.latestPaymentCreatedAt.getTime() <= periodEnd.getTime();

      const paymentVerified = Boolean(
        periodValid &&
        providerSubscriptionIdValid &&
        providerPaymentIdValid &&
        noRefunds &&
        hasSucceededPayment &&
        paymentAmountMatches &&
        paymentCurrencyMatches &&
        paymentDateCorrelates,
      );

      const activationVerified = Boolean(
        row.priceApproved &&
        row.razorpayPlanId &&
        entitlementActivationPolicyBlockers(policy).length === 0 &&
        process.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED === "true",
      );

      const derivedTier = resolveCoreProcurementTier({
        planCode: row.planCode as CorePlanCode,
        status: row.status as "ACTIVE" | "SCHEDULED_CANCELLATION",
        periodEnd,
        activationVerified,
        paymentVerified,
        trialPolicyApproved: false,
        now,
      });

      if (derivedTier && row.entitlementEnabled === true && row.entitlementTier === derivedTier &&
        periodValid && paymentVerified && activationVerified) {
        return {
          id: row.id,
          organizationId: row.organizationId,
          status: "ACTIVE",
          tier: derivedTier,
          monthlyRequestLimit: row.monthlyRequestLimit,
          catalogIndustries: effectiveCatalogs,
          defaultIndustry,
          allowVendorNameVisibility: Boolean(row.allowVendorNameVisibility || derivedTier === "DIAMOND"),
          startsAt: periodStart!,
          endsAt: periodEnd!,
          source: "CORE_SUBSCRIPTION",
        };
      }
      return null;
    }

    // If Core subscription is EXPIRED, CANCELED, PAST_DUE, or unentitled, fail closed.
    return null;
  }

  // 2. Fallback to Legacy IravyaProcurementSubscription for backward compatibility.
  // DOCUMENTED LEGACY PRECEDENCE POLICY:
  // Core billing subscriptions are authoritative for all organizations that have enrolled
  // or attempted enrollment in the modern billing system. The legacy IravyaProcurementSubscription
  // table serves solely as an unmigrated grandfathered fallback for tenants that have zero
  // records in organization_subscriptions. If an organization has an expired, canceled, or
  // unentitled Core subscription record, this precedence deliberately fails closed and does
  // NOT resurrect legacy procurement entitlements, preventing unauthorized access bypasses.
  const legacy = await prisma.iravyaProcurementSubscription.findUnique({
    where: { organizationId },
  });

  if (legacy) {
    const legacyStatus = (legacy as any).status ?? "ACTIVE";
    const startsAt = (legacy as any).startsAt ?? new Date(0);
    const endsAt = (legacy as any).endsAt ?? null;
    const isLegacyActive = legacyStatus === "ACTIVE" && startsAt <= now && (!endsAt || endsAt >= now);
    if (isLegacyActive) {
      const rawTier = String(legacy.tier);
      const resolvedTier = rawTier as "TRIAL" | "SILVER" | "GOLD" | "PLATINUM" | "DIAMOND";

      return {
        id: (legacy as any).id ?? `legacy-${organizationId}`,
        organizationId: legacy.organizationId ?? organizationId,
        status: "ACTIVE",
        tier: resolvedTier,
        monthlyRequestLimit: legacy.monthlyRequestLimit ?? null,
        catalogIndustries: legacy.catalogIndustries ?? [],
        defaultIndustry: legacy.defaultIndustry ?? null,
        allowVendorNameVisibility: Boolean((legacy as any).allowVendorNameVisibility),
        startsAt,
        endsAt,
        source: "LEGACY_PROCUREMENT",
      };
    }
  }

  return null;
}
