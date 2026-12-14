import { pool, prismaUnscoped as prisma } from "@/lib/prisma.mts";
import type { BillingPaginationQueryType } from "../api/billing.dto.mts";
import { hasCompletedSyntheticUpgradeEntitlement } from "../services/synthetic-upgrade-vertical-slice.service.mts";

export interface BillingPlanRow {
  code: string;
  name: string;
  description: string | null;
  supportTier: string | null;
  sortOrder: number;
  isDefault: boolean;
  trialDurationDays: number | null;
  trialCatalogAvailable: boolean;
  salesAssisted: boolean;
  procurement: {
    enabled: boolean;
    tier: string;
    monthlyRequestLimit: number | null;
    catalogIndustries: string[];
    offerTiers: string[];
    allowVendorNameVisibility: boolean;
  };
  currentPlanCode: string | null;
  features: Record<string, boolean>;
  limits: {
    maxVendors: number | null;
    maxSuperAdmins: number | null;
    maxEmployees: number | null;
    monthlyBidLimit: number | null;
    storageMb: number | null;
  };
  prices: Array<{
    planPriceId: string;
    interval: "MONTH" | "YEAR";
    currency: string;
    amountMinor: number;
    razorpayPlanId: string | null;
  }>;
}

export class PrismaCustomerBillingRepository {
  async listCurrentPlans(organizationId: string | null, trialCatalog?: { code: string | null; version: number | null }): Promise<{ currentPlanCode: string; hasBillingCustomer: boolean; plans: BillingPlanRow[] }> {
    const rows = await prisma.$queryRaw<Array<{
      code: string; name: string; description: string | null; supportTier: string | null; sortOrder: number;
      isDefault: boolean; trialDurationDays: number | null; salesAssisted: boolean; procurement: BillingPlanRow["procurement"];
      currentPlanCode: string | null; features: Record<string, boolean>;
      trialCatalogAvailable: boolean;
      maxVendors: number | null; maxSuperAdmins: number | null; maxEmployees: number | null; monthlyBidLimit: number | null; storageMb: number | null;
      prices: Array<{ planPriceId: string; interval: "MONTH" | "YEAR"; currency: string; amountMinor: number; razorpayPlanId: string | null }>;
      hasBillingCustomer: boolean;
    }>>`
      WITH organization_scope AS (
        SELECT o."id",o."assignedPlanPriceId",current_plan."code" AS "currentPlanCode"
        FROM "organizations" o
        INNER JOIN "plans" current_plan ON current_plan."id"=o."planId"
        WHERE ${organizationId}::text IS NOT NULL AND o."id"=${organizationId}
          AND o."status" IN ('ACTIVE','TRIAL') AND o."deletedAt" IS NULL
      )
      SELECT p."code",p."name",p."description",p."supportTier",p."sortOrder",p."isDefault",p."trialDurationDays",p."salesAssisted",organization_scope."currentPlanCode",
        jsonb_build_object(
          'enabled',COALESCE(entitlement.enabled,false),'tier',entitlement.tier::text,
          'monthlyRequestLimit',entitlement."monthlyRequestLimit",'catalogIndustries',entitlement."catalogIndustries",
          'offerTiers',entitlement."offerTiers",'allowVendorNameVisibility',entitlement."allowVendorNameVisibility"
        ) AS procurement,
        jsonb_build_object(
          'featureVendorPortal',p."featureVendorPortal",'featureRfq',p."featureRfq",
          'featureBidSubmission',p."featureBidSubmission",'featureNegotiations',p."featureNegotiations",
          'featureBudget',p."featureBudget",'featurePurchaseOrders',p."featurePurchaseOrders",
          'featureApprovalWorkflow',p."featureApprovalWorkflow",'featureAdvancedAnalytics',p."featureAdvancedAnalytics",
          'featureEmailNotifications',p."featureEmailNotifications",'featureReminders',p."featureReminders",
          'featureAuditLogs',p."featureAuditLogs",'featureRbac',p."featureRbac",
          'featureMfa',p."featureMfa",'featureWhiteLabel',p."featureWhiteLabel"
        ) AS features,
        p."maxVendors",p."maxSuperAdmins",p."maxEmployees",p."monthlyBidLimit",p."storageMb",
        EXISTS (SELECT 1 FROM trial_catalog_entries tc WHERE tc."planId"=p.id AND tc.code=${trialCatalog?.code ?? null} AND tc.version=${trialCatalog?.version ?? null}
          AND tc.enabled=true AND tc."durationDays"=30
          AND tc."perOrganizationLimit"=1 AND tc."paymentMethodRequired"=false AND tc."postExpiryBehavior"='SUSPEND'
          AND tc."effectiveFrom"<=CURRENT_TIMESTAMP AND (tc."effectiveUntil" IS NULL OR tc."effectiveUntil">CURRENT_TIMESTAMP))
          AND (organization_scope."id" IS NULL OR (
            organization_scope."assignedPlanPriceId" IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM organization_subscriptions ts
              WHERE ts."organizationId"=organization_scope."id" AND ts."trialCatalogEntryId" IS NOT NULL
            )
          )) AS "trialCatalogAvailable",
        COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'planPriceId',pp."id",'interval',pp."interval"::text,'currency',pp."currency",
          'amountMinor',pp."amountMinor",'razorpayPlanId',pp."razorpayPlanId"
        ) ORDER BY pp."interval")
          FROM (
            SELECT DISTINCT ON (candidate."interval") candidate.*
            FROM "plan_prices" candidate
            WHERE candidate."planId"=p."id" AND candidate."isApproved"=true AND candidate."amountMinor" IS NOT NULL
              AND candidate."effectiveFrom" IS NOT NULL
              AND candidate."effectiveFrom"<=CURRENT_TIMESTAMP
              AND (candidate."effectiveUntil" IS NULL OR candidate."effectiveUntil">CURRENT_TIMESTAMP)
            ORDER BY candidate."interval",candidate."version" DESC,candidate."effectiveFrom" DESC
          ) pp), '[]'::jsonb) AS prices,
        (organization_scope."id" IS NOT NULL) AS "hasBillingCustomer"
      FROM "plans" p
      LEFT JOIN plan_procurement_entitlements entitlement ON entitlement."planId"=p.id
      LEFT JOIN organization_scope ON true
      WHERE (${organizationId}::text IS NULL OR organization_scope."id" IS NOT NULL)
        AND p."isActive"=true AND p."isInternal"=false AND p."publicationStatus"='PUBLIC'
      ORDER BY p."sortOrder",p."isDefault" DESC,p."name"
    `;
    if (!rows.length) return { currentPlanCode: "", hasBillingCustomer: false, plans: [] };
    const first = rows[0]!;
    return {
      currentPlanCode: first.currentPlanCode ?? "",
      hasBillingCustomer: rows.some((row) => row.hasBillingCustomer),
      plans: rows.map((row) => ({
        code: row.code,
        name: row.name,
        description: row.description,
        supportTier: row.supportTier,
        sortOrder: row.sortOrder,
        isDefault: row.isDefault,
        trialDurationDays: row.trialDurationDays,
        trialCatalogAvailable: row.trialCatalogAvailable,
        salesAssisted: row.salesAssisted,
        procurement: row.procurement,
        currentPlanCode: row.currentPlanCode,
        features: row.features,
        limits: {
          maxVendors: row.maxVendors,
          maxSuperAdmins: row.maxSuperAdmins,
          maxEmployees: row.maxEmployees,
          monthlyBidLimit: row.monthlyBidLimit,
          storageMb: row.storageMb,
        },
        prices: row.prices ?? [],
      })),
    };
  }

  listPublicPlans(trialCatalog?: { code: string | null; version: number | null }) {
    return this.listCurrentPlans(null, trialCatalog);
  }

  async getSubscription(organizationId: string, pagination: BillingPaginationQueryType) {
    const rows = await prisma.$queryRaw<Array<{
      currentPlanCode: string; currentPlanName: string; subscriptionId: string | null;
      status: string | null; planCode: string | null; subscriptionPlanName: string | null; providerSubscriptionId: string | null; providerPlanId: string | null; trialCatalogEntryId: string | null; interval: "MONTH" | "YEAR" | null; amountMinor: number | null; currency: string | null;
      currentPeriodStart: Date | null; currentPeriodEnd: Date | null; trialEndsAt: Date | null; trialWelcomeAcknowledgedAt: Date | null;
      providerPaidCount: number | null; providerTotalCount: number | null; providerChargeAt: Date | null;
      providerStartAt: Date | null; providerEndedAt: Date | null; providerSnapshotSubscriptionId: string | null; providerSnapshotVerifiedAt: Date | null;
      cancelAtPeriodEnd: boolean | null; paymentStatus: string | null; providerStatus: string | null; checkoutOperationId: string | null;
      currentPlanAmountMinor: number | null; currentPlanInterval: "MONTH" | "YEAR" | null; currentPlanCurrency: string | null;
      platformAccessUntil: Date | null; billingEnforced: boolean;
      assignedPlanPriceId: string | null; assignedPriceInterval: "MONTH" | "YEAR" | null;
      assignedPriceAmountMinor: number | null; assignedPriceCurrency: string | null;
      assignedPriceRazorpayPlanId: string | null; assignedPriceAvailable: boolean;
    }>>`
      SELECT current_plan."code" AS "currentPlanCode",current_plan."name" AS "currentPlanName",
        s."id" AS "subscriptionId",s."status"::text AS status,s."razorpaySubscriptionId" AS "providerSubscriptionId",s."trialCatalogEntryId",COALESCE(paid_plan."code",trial_plan."code") AS "planCode",
        COALESCE(paid_plan."name",trial_plan."name") AS "subscriptionPlanName",
        pp."razorpayPlanId" AS "providerPlanId",
        pp."interval"::text AS interval,
        CASE WHEN pp."isApproved" THEN pp."amountMinor" ELSE NULL END AS "amountMinor",
        CASE WHEN pp."isApproved" THEN pp."currency" ELSE NULL END AS currency,
        s."currentPeriodStart",s."currentPeriodEnd",s."trialEndsAt",s."trialWelcomeAcknowledgedAt",s."cancelAtPeriodEnd",s."providerStatus",
        CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerPaidCount" END AS "providerPaidCount",
        CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerTotalCount" END AS "providerTotalCount",
        CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerChargeAt" END AS "providerChargeAt",
        CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerStartAt" END AS "providerStartAt",
        CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerEndedAt" END AS "providerEndedAt",
        CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerSnapshotVerifiedAt" END AS "providerSnapshotVerifiedAt",
        current_plan_price."amountMinor" AS "currentPlanAmountMinor",
        current_plan_price.interval AS "currentPlanInterval",
        current_plan_price.currency AS "currentPlanCurrency",
      o."platformAccessUntil",o."billingEnforced",o."assignedPlanPriceId",
      assigned_price."interval"::text AS "assignedPriceInterval",
      assigned_price."amountMinor" AS "assignedPriceAmountMinor",
      assigned_price."currency" AS "assignedPriceCurrency",
      assigned_price."razorpayPlanId" AS "assignedPriceRazorpayPlanId",
      COALESCE(assigned_price."planId"=o."planId" AND current_plan."isActive"=true
        AND current_plan."isInternal"=false AND current_plan."publicationStatus"='PUBLIC'
        AND assigned_price."isApproved"=true AND assigned_price."currency"='INR'
        AND assigned_price."amountMinor">0 AND assigned_price."razorpayPlanId" IS NOT NULL
        AND assigned_price."effectiveFrom"<=CURRENT_TIMESTAMP
        AND (assigned_price."effectiveUntil" IS NULL OR assigned_price."effectiveUntil">CURRENT_TIMESTAMP),false)
        AS "assignedPriceAvailable",
        (SELECT pt."status"::text FROM "payment_transactions" pt
          WHERE pt."organizationId"=o."id" AND pt."subscriptionId"=s."id"
          ORDER BY pt."createdAt" DESC LIMIT 1) AS "paymentStatus",
        (SELECT bpo."id" FROM "billing_provider_operations" bpo
          WHERE bpo."organizationId"=o."id" AND bpo."product"='BIDMI_CORE'
            AND bpo."operationType"='SUBSCRIPTION_CREATE' AND bpo."idempotencyKey"=s."idempotencyKey"
          ORDER BY bpo."createdAt" DESC LIMIT 1) AS "checkoutOperationId"
      FROM "organizations" o
      INNER JOIN "plans" current_plan ON current_plan."id"=o."planId"
      LEFT JOIN "plan_prices" assigned_price ON assigned_price."id"=o."assignedPlanPriceId"
      LEFT JOIN LATERAL (
        SELECT cpp."amountMinor", cpp."interval"::text AS interval, cpp."currency"
        FROM "plan_prices" cpp
        WHERE cpp."planId"=o."planId" AND cpp."isApproved"=true
          AND cpp."effectiveFrom"<=CURRENT_TIMESTAMP
          AND (cpp."effectiveUntil" IS NULL OR cpp."effectiveUntil">CURRENT_TIMESTAMP)
        ORDER BY CASE WHEN cpp."id"=o."assignedPlanPriceId" THEN 0 ELSE 1 END,
          CASE WHEN cpp."interval"='MONTH' THEN 0 ELSE 1 END, cpp."version" DESC, cpp."effectiveFrom" DESC LIMIT 1
      ) current_plan_price ON true
      LEFT JOIN LATERAL (
        SELECT sub.* FROM "organization_subscriptions" sub
        WHERE sub."organizationId"=o."id"
         ORDER BY CASE
           WHEN sub."status" IN ('ACTIVE','PAST_DUE','SCHEDULED_CANCELLATION')
             AND sub."currentPeriodStart"<=CURRENT_TIMESTAMP AND sub."currentPeriodEnd">CURRENT_TIMESTAMP THEN 0
           WHEN sub."status"='TRIALING' AND sub."trialEndsAt">CURRENT_TIMESTAMP
             AND sub."currentPeriodStart"<=CURRENT_TIMESTAMP THEN 1
           WHEN sub."status"='PENDING_AUTHORIZATION' THEN 2 ELSE 3 END,
          sub."createdAt" DESC LIMIT 1
      ) s ON true
      LEFT JOIN "plan_prices" pp ON pp."id"=s."planPriceId"
      LEFT JOIN "plans" paid_plan ON paid_plan."id"=pp."planId"
      LEFT JOIN "trial_catalog_entries" trial_catalog ON trial_catalog."id"=s."trialCatalogEntryId"
      LEFT JOIN "plans" trial_plan ON trial_plan."id"=trial_catalog."planId"
      WHERE o."id"=${organizationId} AND o."status"='ACTIVE' AND o."deletedAt" IS NULL
    `;
    const current = rows[0];
    if (!current) return null;
    const [history, historyCount, pendingOperations] = current.subscriptionId ? await Promise.all([
      prisma.$queryRaw<Array<{ id: string; fromStatus: string | null; toStatus: string; source: string; reason: string | null; occurredAt: Date }>>`
        SELECT h."id",h."fromStatus"::text AS "fromStatus",h."toStatus"::text AS "toStatus",h."source",h."reason",h."occurredAt"
        FROM "subscription_history" h
        INNER JOIN "organization_subscriptions" s ON s."id"=h."subscriptionId"
        WHERE s."organizationId"=${organizationId} AND s."id"=${current.subscriptionId}
        ORDER BY h."occurredAt" DESC,h."id" DESC LIMIT ${pagination.limit} OFFSET ${pagination.offset}
      `,
      prisma.$queryRaw<Array<{ total: bigint }>>`
        SELECT count(*) AS total FROM "subscription_history" h
        INNER JOIN "organization_subscriptions" s ON s."id"=h."subscriptionId"
        WHERE s."organizationId"=${organizationId} AND s."id"=${current.subscriptionId}
      `,
      prisma.$queryRaw<Array<{ id: string; operationType: string; state: string; reconciliationStatus: string; createdAt: Date; updatedAt: Date }>>`
        SELECT id,"operationType"::text AS "operationType",state::text AS state,"reconciliationStatus","createdAt","updatedAt"
        FROM billing_provider_operations
        WHERE "organizationId"=${organizationId} AND product='BIDMI_CORE'
          AND (state IN ('PENDING','SUBMITTED','AMBIGUOUS','RECONCILIATION_REQUIRED') OR "reconciliationStatus"='PENDING')
        ORDER BY "updatedAt" DESC LIMIT 20
      `,
    ]) : [[], [], []];
    const pendingCheckout = await prisma.$queryRaw<Array<{
      id: string; providerSubscriptionId: string | null; planCode: string; planName: string;
      interval: "MONTH" | "YEAR"; amountMinor: number; currency: string;
    }>>`
      SELECT s.id,s."razorpaySubscriptionId" AS "providerSubscriptionId",p.code AS "planCode",
        p.name AS "planName",pp.interval,pp."amountMinor",pp.currency
      FROM organization_subscriptions s JOIN plan_prices pp ON pp.id=s."planPriceId"
      JOIN plans p ON p.id=pp."planId"
      WHERE s."organizationId"=${organizationId} AND s.status='PENDING_AUTHORIZATION'
      ORDER BY s."createdAt" DESC LIMIT 1
    `;
    return {
      pendingCheckout: pendingCheckout[0] ?? null,
      organizationPlan: {
        code: current.currentPlanCode,
        name: current.currentPlanName,
        assignedPlanPrice: current.assignedPlanPriceId ? {
          id: current.assignedPlanPriceId,
          interval: current.assignedPriceInterval,
          amountMinor: current.assignedPriceAmountMinor,
          currency: current.assignedPriceCurrency,
          razorpayPlanId: current.assignedPriceRazorpayPlanId,
          available: current.assignedPriceAvailable,
        } : null,
        assignmentError: current.assignedPlanPriceId &&
          (current.assignedPriceAmountMinor == null || current.assignedPriceAmountMinor < 0 ||
            (current.assignedPriceAmountMinor > 0 && !current.assignedPriceAvailable))
          ? "The platform-assigned plan price is unavailable. Ask the platform administrator to assign an active Razorpay-linked price."
          : null,
        approvedPrice: current.currentPlanAmountMinor != null ? {
          amountMinor: current.currentPlanAmountMinor,
          interval: current.currentPlanInterval as "MONTH" | "YEAR",
          currency: current.currentPlanCurrency ?? "INR",
        } : null,
        platformAccessUntil: current.platformAccessUntil,
        billingEnforced: current.billingEnforced,
      },
      subscription: current.subscriptionId ? {
        id: current.subscriptionId,
        status: current.status,
        trialCatalogEntryId: current.trialCatalogEntryId,
        planCode: current.planCode,
        planName: current.subscriptionPlanName,
        providerSubscriptionId: current.providerSubscriptionId,
        providerPlanId: current.providerPlanId,
        interval: current.interval,
        amountMinor: current.amountMinor,
        currency: current.currency,
        currentPeriodStart: current.currentPeriodStart,
        currentPeriodEnd: current.currentPeriodEnd,
        providerPaidCount: current.providerPaidCount,
        providerTotalCount: current.providerTotalCount,
        providerRemainingCount: current.providerPaidCount != null && current.providerTotalCount != null
          ? Math.max(0, current.providerTotalCount - current.providerPaidCount) : null,
        providerChargeAt: current.providerChargeAt,
        providerStartAt: current.providerStartAt,
        providerEndedAt: current.providerEndedAt,
        providerSnapshotVerifiedAt: current.providerSnapshotVerifiedAt,
        trialEndsAt: current.trialEndsAt,
        trialWelcomeAcknowledgedAt: current.trialWelcomeAcknowledgedAt,
        cancelAtPeriodEnd: current.cancelAtPeriodEnd,
        paymentStatus: current.paymentStatus,
        providerStatus: current.providerStatus,
        checkoutOperationId: current.checkoutOperationId,
      } : null,
      history: {
        items: history,
        total: Number(historyCount[0]?.total ?? 0n),
        limit: pagination.limit,
        offset: pagination.offset,
      },
      pendingOperations,
    };
  }

  async getEntitlementEvidence(organizationId: string, subscriptionId: string) {
    const rows = await prisma.$queryRaw<Array<{
      organizationStatus: "ACTIVE" | "TRIAL" | "SUSPENDED";
      status: "TRIALING" | "PENDING_AUTHORIZATION" | "ACTIVE" | "PAST_DUE" | "SCHEDULED_CANCELLATION" | "CANCELED" | "EXPIRED";
      providerSubscriptionId: string | null; currentPeriodStart: Date | null; currentPeriodEnd: Date | null;
      trialEndsAt: Date | null; createdAt: Date; planCode: string; interval: "MONTH" | "YEAR" | null;
      amountMinor: number | null; currency: string | null; razorpayPlanId: string | null; approved: boolean | null;
      effectiveFrom: Date | null; effectiveUntil: Date | null; trialCatalogId: string | null; trialCatalogCode: string | null; trialCatalogVersion: number | null;
      trialDurationDays: number | null; trialPerOrganizationLimit: number | null; trialPaymentMethodRequired: boolean | null; trialPostExpiryBehavior: string | null; trialCatalogEnabled: boolean | null;
      trialPolicyVersion: string | null; trialDecisionRef: string | null; trialEntitlementDecisionRef: string | null;
      trialCatalogDecisionRef: string | null; trialDecouplingDecisionRef: string | null; trialEffectiveFrom: Date | null; trialEffectiveUntil: Date | null;
      currentPlanPriceId: string;
    }>>`
      SELECT o.status AS "organizationStatus",s.status::text AS status,s."razorpaySubscriptionId" AS "providerSubscriptionId",s."planPriceId" AS "currentPlanPriceId",
        s."currentPeriodStart",s."currentPeriodEnd",s."trialEndsAt",(s."createdAt" AT TIME ZONE 'UTC') AS "createdAt",p.code AS "planCode",
        pp."interval"::text AS interval,pp."amountMinor",pp.currency,pp."razorpayPlanId",pp."isApproved" AS approved,
        pp."effectiveFrom",pp."effectiveUntil",tc.id AS "trialCatalogId",tc.code AS "trialCatalogCode",tc.version AS "trialCatalogVersion",
        tc."durationDays" AS "trialDurationDays",tc."perOrganizationLimit" AS "trialPerOrganizationLimit",tc."paymentMethodRequired" AS "trialPaymentMethodRequired",tc.enabled AS "trialCatalogEnabled",
        tc."postExpiryBehavior" AS "trialPostExpiryBehavior",tc."policyVersion" AS "trialPolicyVersion",tc."trialDecisionRef",tc."entitlementDecisionRef" AS "trialEntitlementDecisionRef",
        tc."catalogDecisionRef" AS "trialCatalogDecisionRef",tc."decouplingDecisionRef" AS "trialDecouplingDecisionRef",tc."effectiveFrom" AS "trialEffectiveFrom",tc."effectiveUntil" AS "trialEffectiveUntil"
      FROM organization_subscriptions s
      JOIN organizations o ON o.id=s."organizationId"
      LEFT JOIN plan_prices pp ON pp.id=s."planPriceId"
      LEFT JOIN trial_catalog_entries tc ON tc.id=s."trialCatalogEntryId"
      JOIN plans p ON p.id=COALESCE(pp."planId",tc."planId")
      WHERE s.id=${subscriptionId} AND s."organizationId"=${organizationId} AND o."deletedAt" IS NULL
    `;
    const row = rows[0];
    if (!row) return null;
    const syntheticUpgradeVerified = await hasCompletedSyntheticUpgradeEntitlement(pool, organizationId, subscriptionId, row.currentPlanPriceId);
    const payments = await prisma.$queryRaw<Array<{ amountMinor: number; currency: string; providerCreatedAt: Date | null; providerPaymentId: string | null }>>`
      SELECT "amountMinor",currency,"providerCreatedAt","razorpayPaymentId" AS "providerPaymentId"
      FROM payment_transactions
      WHERE "organizationId"=${organizationId} AND "subscriptionId"=${subscriptionId} AND status='SUCCEEDED'
    `;
    return {
      organizationStatus: row.organizationStatus,
      subscription: {
        status: row.status,
        syntheticUpgradeVerified,
        providerSubscriptionId: row.providerSubscriptionId,
        currentPeriodStart: row.currentPeriodStart,
        currentPeriodEnd: row.currentPeriodEnd,
        trialEndsAt: row.trialEndsAt,
        createdAt: row.createdAt,
        price: row.trialCatalogId ? null : {
          planCode: row.planCode,
          interval: row.interval ?? "MONTH",
          amountMinor: row.amountMinor,
          currency: row.currency ?? "INR",
          razorpayPlanId: row.razorpayPlanId,
          approved: row.approved ?? false,
          effectiveFrom: row.effectiveFrom,
          effectiveUntil: row.effectiveUntil,
        },
        trialCatalog: row.trialCatalogId ? {
          planCode: row.planCode,
          enabled: row.trialCatalogEnabled!, code: row.trialCatalogCode!, version: row.trialCatalogVersion!, durationDays: row.trialDurationDays!,
          perOrganizationLimit: row.trialPerOrganizationLimit!, paymentMethodRequired: row.trialPaymentMethodRequired!,
          postExpiryBehavior: row.trialPostExpiryBehavior!, policyVersion: row.trialPolicyVersion!, trialDecisionRef: row.trialDecisionRef!,
          entitlementDecisionRef: row.trialEntitlementDecisionRef!, catalogDecisionRef: row.trialCatalogDecisionRef!,
          decouplingDecisionRef: row.trialDecouplingDecisionRef!, effectiveFrom: row.trialEffectiveFrom!, effectiveUntil: row.trialEffectiveUntil,
        } : null,
        entitlementBridgeEnabled: process.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED === "true",
        trialEntitlementBridgeEnabled: process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED === "true",
        trialCatalogRuntimeEnabled: process.env.BILLING_TRIAL_CATALOG_ENABLED === "true",
        successfulPayments: payments,
      },
    };
  }

  async getCheckoutOperation(organizationId: string, operationId: string) {
    const rows = await prisma.$queryRaw<Array<{ id: string; state: string; createdAt: Date; updatedAt: Date; subscriptionStatus: string | null }>>`
      SELECT operation."id",operation."state"::text AS state,operation."createdAt",operation."updatedAt",
        subscription."status"::text AS "subscriptionStatus"
      FROM "billing_provider_operations" operation
      LEFT JOIN "organization_subscriptions" subscription
        ON subscription."organizationId"=operation."organizationId" AND subscription."idempotencyKey"=operation."idempotencyKey"
      WHERE operation."id"=${operationId} AND operation."organizationId"=${organizationId}
        AND operation."product"='BIDMI_CORE' AND operation."operationType"='SUBSCRIPTION_CREATE'
      LIMIT 1
    `;
    return rows[0] ?? null;
  }

  async listPayments(organizationId: string, pagination: BillingPaginationQueryType) {
    const safeHttps = (value: string | null | undefined): string | null => {
      if (!value?.trim()) return null;
      try {
        const parsed = new URL(value.trim());
        return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed.toString() : null;
      } catch {
        return null;
      }
    };
    const [rows, count] = await Promise.all([
      prisma.$queryRaw<Array<{
        id: string;
        providerReference: string | null;
        amountMinor: number;
        currency: string;
        status: string;
        createdAt: Date;
        providerCreatedAt: Date | null;
        subscriptionId: string | null;
        invoiceId: string | null;
        invoiceNumber: string | null;
        invoiceStatus: string | null;
        invoiceDocumentAvailable: boolean;
        invoiceReconciliationStatus: string | null;
        invoiceReconciliationErrorCode: string | null;
        razorpayInvoiceId: string | null;
        razorpayInvoiceStatus: string | null;
        razorpayDocumentType: string | null;
        razorpayUrl: string | null;
        planName: string | null;
        planCode: string | null;
        interval: string | null;
      }>>`
      SELECT payment."id",
        payment."razorpayPaymentId" AS "providerReference",
        payment."amountMinor",
        payment."currency",
        payment."status"::text AS status,
        payment."createdAt",
        payment."providerCreatedAt",
        payment."subscriptionId",
        invoice.id AS "invoiceId",
        invoice."invoiceNumber" AS "invoiceNumber",
        invoice.status::text AS "invoiceStatus",
        (invoice.id IS NOT NULL AND invoice.status::text IN ('ISSUED','PAID') AND invoice."documentStorageKey" IS NOT NULL AND invoice."documentSha256" IS NOT NULL) AS "invoiceDocumentAvailable",
        recon.status AS "invoiceReconciliationStatus",
        recon."lastErrorCode" AS "invoiceReconciliationErrorCode",
        COALESCE(payment."providerPayload"->>'invoice_id', invoice."billingSnapshot"->'invoice'->>'providerInvoiceId') AS "razorpayInvoiceId",
        COALESCE(payment."providerPayload"->>'invoice_status', invoice."billingSnapshot"->'invoice'->>'providerInvoiceStatus') AS "razorpayInvoiceStatus",
        COALESCE(payment."providerPayload"->>'invoice_document_type', CASE WHEN COALESCE(payment."providerPayload"->>'invoice_short_url', invoice."billingSnapshot"->'invoice'->>'providerInvoiceUrl', invoice."billingSnapshot"->'invoice'->>'razorpayUrl') IS NOT NULL THEN 'PROVIDER_PAYMENT_RECEIPT' ELSE NULL END) AS "razorpayDocumentType",
        COALESCE(payment."providerPayload"->>'invoice_short_url', invoice."billingSnapshot"->'invoice'->>'providerInvoiceUrl', invoice."billingSnapshot"->'invoice'->>'razorpayUrl') AS "razorpayUrl",
        p.name AS "planName",
        p.code AS "planCode",
        pp.interval::text AS interval
      FROM "payment_transactions" payment
      LEFT JOIN "organization_subscriptions" s ON s.id = payment."subscriptionId"
      LEFT JOIN "billing_payment_contexts" bpc ON bpc."paymentId" = payment.id AND bpc."organizationId" = payment."organizationId"
      LEFT JOIN "plan_prices" pp ON pp.id = COALESCE(bpc."planPriceId", s."planPriceId")
      LEFT JOIN "plans" p ON p.id = pp."planId"
      LEFT JOIN "billing_invoices" invoice ON invoice."paymentId" = payment.id
      LEFT JOIN "billing_invoice_reconciliation_jobs" recon ON recon."paymentId" = payment.id
      WHERE payment."organizationId"=${organizationId}
      ORDER BY payment."createdAt" DESC,payment."id" DESC
      LIMIT ${pagination.limit} OFFSET ${pagination.offset}
      `,
      prisma.$queryRaw<Array<{ total: bigint }>>`SELECT count(*) AS total FROM "payment_transactions" WHERE "organizationId"=${organizationId}`,
    ]);
    return {
      items: rows.map((row) => ({ ...row, razorpayUrl: safeHttps(row.razorpayUrl) })),
      total: Number(count[0]?.total ?? 0n),
      limit: pagination.limit,
      offset: pagination.offset,
    };
  }

  async listInvoices(organizationId: string, pagination: BillingPaginationQueryType) {
    const safeHttps = (value: string | null | undefined): string | null => {
      if (!value?.trim()) return null;
      try {
        const parsed = new URL(value.trim());
        return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed.toString() : null;
      } catch {
        return null;
      }
    };
    const [rows, count] = await Promise.all([
      prisma.$queryRaw<Array<{
        id: string;
        paymentId: string | null;
        providerPaymentId: string | null;
        invoiceNumber: string | null;
        status: string;
        currency: string;
        subtotalMinor: number;
        taxMinor: number | null;
        totalMinor: number;
        issuedAt: Date | null;
        createdAt: Date;
        documentStorageKey: string | null;
        documentSha256: string | null;
        issuanceErrorCode: string | null;
        reconciliationStatus: string | null;
        reconciliationErrorCode: string | null;
        razorpayInvoiceId: string | null;
        razorpayInvoiceStatus: string | null;
        razorpayDocumentType: string | null;
        razorpayUrl: string | null;
        planName: string | null;
        planCode: string | null;
        interval: string | null;
      }>>`
        SELECT invoice.id,invoice."paymentId",pt."razorpayPaymentId" AS "providerPaymentId",
          invoice."invoiceNumber",invoice.status::text AS status,invoice.currency,
          invoice."subtotalMinor",invoice."taxMinor",invoice."totalMinor",invoice."issuedAt",invoice."createdAt",invoice."documentStorageKey",invoice."documentSha256",
          invoice."issuanceErrorCode",recon.status AS "reconciliationStatus",recon."lastErrorCode" AS "reconciliationErrorCode",
          COALESCE(pt."providerPayload"->>'invoice_id', invoice."billingSnapshot"->'invoice'->>'providerInvoiceId') AS "razorpayInvoiceId",
          COALESCE(pt."providerPayload"->>'invoice_status', invoice."billingSnapshot"->'invoice'->>'providerInvoiceStatus') AS "razorpayInvoiceStatus",
          COALESCE(pt."providerPayload"->>'invoice_document_type', CASE WHEN COALESCE(pt."providerPayload"->>'invoice_short_url', invoice."billingSnapshot"->'invoice'->>'providerInvoiceUrl', invoice."billingSnapshot"->'invoice'->>'razorpayUrl') IS NOT NULL THEN 'PROVIDER_PAYMENT_RECEIPT' ELSE NULL END) AS "razorpayDocumentType",
          COALESCE(pt."providerPayload"->>'invoice_short_url', invoice."billingSnapshot"->'invoice'->>'providerInvoiceUrl', invoice."billingSnapshot"->'invoice'->>'razorpayUrl') AS "razorpayUrl",
          p.name AS "planName",p.code AS "planCode",pp.interval::text AS interval
        FROM billing_invoices invoice
        LEFT JOIN payment_transactions pt ON pt.id = invoice."paymentId"
        LEFT JOIN billing_invoice_reconciliation_jobs recon ON recon."paymentId"=invoice."paymentId"
        LEFT JOIN organization_subscriptions s ON s.id = invoice."subscriptionId"
        LEFT JOIN plan_prices pp ON pp.id = s."planPriceId"
        LEFT JOIN plans p ON p.id = pp."planId"
        WHERE invoice."organizationId"=${organizationId}
        ORDER BY invoice."createdAt" DESC,invoice.id DESC
        LIMIT ${pagination.limit} OFFSET ${pagination.offset}
      `,
      prisma.$queryRaw<Array<{ total: bigint }>>`SELECT count(*) AS total FROM billing_invoices WHERE "organizationId"=${organizationId}`,
    ]);
    return {
      items: rows.map(({ documentStorageKey, documentSha256, ...row }) => ({
        ...row,
        razorpayUrl: safeHttps(row.razorpayUrl),
        documentAvailable: ["ISSUED", "PAID"].includes(row.status) && Boolean(documentStorageKey && documentSha256),
      })),
      total: Number(count[0]?.total ?? 0n),
      limit: pagination.limit,
      offset: pagination.offset,
    };
  }
}
