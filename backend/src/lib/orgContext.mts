import { pool, prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { PlanFeatures } from "@/modules/auth/interface.mts";
import { readCommercialPolicy } from "@/modules/billing/domain/commercial-policy-runtime.mts";
import { PENDING_COMMERCIAL_POLICY } from "@/modules/billing/domain/commercial-policy.mts";
import { hasEffectiveBillingEntitlement } from "@/modules/billing/domain/entitlement-access.mts";
import { planToFeatures } from "@/lib/plan-features.mts";
import { hasCompletedSyntheticUpgradeEntitlement } from "@/modules/billing/services/synthetic-upgrade-vertical-slice.service.mts";
import {
  activeOrganizationWhere,
  mergeActiveOrgWhere,
} from "@/lib/orgGuard.mts";

export { planToFeatures } from "@/lib/plan-features.mts";

export async function resolveOrgPlanContext(organizationId: string | null): Promise<{
  organizationId: string | null;
  planCode: string | null;
  features: PlanFeatures | null;
  /** Display name for the tenant — never use slug in buyer UI. */
  organizationName: string | null;
  organizationSlug: string | null;
  companyName: string | null;
  companyWebsite: string | null;
  billingEnforced: boolean;
  hasBillingAccess: boolean;
  organizationStatus: string | null;
}> {
  if (!organizationId) {
    return {
      organizationId: null,
      planCode: null,
      features: null,
      organizationName: null,
      organizationSlug: null,
      companyName: null,
      companyWebsite: null,
      billingEnforced: false,
      hasBillingAccess: false,
      organizationStatus: null,
    };
  }

  // activeOrganizationWhere — reject soft-deleted tenants
  const org = await prisma.organization.findFirst({
    where: mergeActiveOrgWhere({ id: organizationId }),
    include: { plan: true },
  });
  if (!org) throw new AppError("Organization not found", 404);
  if (org.status === "SUSPENDED") {
    throw new AppError("Organization is suspended. Contact support.", 403);
  }

  const subscriptions = org.billingEnforced ? await prisma.organizationSubscription.findMany({
    where: { organizationId: org.id, status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "SCHEDULED_CANCELLATION"] } },
    orderBy: { updatedAt: "desc" },
    include: {
      planPrice: { include: { plan: true } },
      trialCatalogEntry: true,
      payments: { where: { status: "SUCCEEDED" }, select: { amountMinor: true, currency: true, providerCreatedAt: true, razorpayPaymentId: true } },
    },
  }) : [];
  const subscription = subscriptions.find((item) => item.status !== "TRIALING") ??
    subscriptions.find((item) => item.status === "TRIALING") ?? null;
  const planForEntitlement = subscription?.planPrice?.plan ?? (subscription?.trialCatalogEntry
    ? await prisma.plan.findUnique({ where: { id: subscription.trialCatalogEntry.planId } }) : null);
  const syntheticUpgradeVerified = subscription?.planPrice && subscription.planPriceId
    ? await hasCompletedSyntheticUpgradeEntitlement(pool, org.id, subscription.id, subscription.planPriceId)
    : false;
  let commercialPolicy = PENDING_COMMERCIAL_POLICY;
  try { commercialPolicy = readCommercialPolicy(process.env); } catch { /* malformed policy denies enforced access */ }
  const hasBillingAccess = hasEffectiveBillingEntitlement({
    enforced: org.billingEnforced,
    organizationStatus: org.status,
    subscription: subscription && planForEntitlement ? {
      status: subscription.status,
      syntheticUpgradeVerified,
      providerSubscriptionId: subscription.razorpaySubscriptionId,
      currentPeriodStart: subscription.currentPeriodStart,
      currentPeriodEnd: subscription.currentPeriodEnd,
      trialEndsAt: subscription.trialEndsAt,
      createdAt: subscription.createdAt,
      price: subscription.planPrice ? {
        planCode: planForEntitlement.code,
        interval: subscription.planPrice.interval,
        amountMinor: subscription.planPrice.amountMinor,
        currency: subscription.planPrice.currency,
        razorpayPlanId: subscription.planPrice.razorpayPlanId,
        approved: subscription.planPrice.isApproved,
        effectiveFrom: subscription.planPrice.effectiveFrom,
        effectiveUntil: subscription.planPrice.effectiveUntil,
      } : null,
      trialCatalog: subscription.trialCatalogEntry ? {
        enabled: subscription.trialCatalogEntry.enabled,
        code: subscription.trialCatalogEntry.code,
        version: subscription.trialCatalogEntry.version,
        durationDays: subscription.trialCatalogEntry.durationDays,
        perOrganizationLimit: subscription.trialCatalogEntry.perOrganizationLimit,
        paymentMethodRequired: subscription.trialCatalogEntry.paymentMethodRequired,
        postExpiryBehavior: subscription.trialCatalogEntry.postExpiryBehavior,
        policyVersion: subscription.trialCatalogEntry.policyVersion,
        trialDecisionRef: subscription.trialCatalogEntry.trialDecisionRef,
        entitlementDecisionRef: subscription.trialCatalogEntry.entitlementDecisionRef,
        catalogDecisionRef: subscription.trialCatalogEntry.catalogDecisionRef,
        decouplingDecisionRef: subscription.trialCatalogEntry.decouplingDecisionRef,
        effectiveFrom: subscription.trialCatalogEntry.effectiveFrom,
        effectiveUntil: subscription.trialCatalogEntry.effectiveUntil,
      } : null,
      entitlementBridgeEnabled: process.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED === "true",
      trialEntitlementBridgeEnabled: process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED === "true",
      trialCatalogRuntimeEnabled: process.env.BILLING_TRIAL_CATALOG_ENABLED === "true",
      successfulPayments: subscription.payments.map((payment) => ({
        amountMinor: payment.amountMinor,
        currency: payment.currency,
        providerCreatedAt: payment.providerCreatedAt,
        providerPaymentId: payment.razorpayPaymentId,
      })),
    } : null,
  }, commercialPolicy);
  const effectivePlan = org.billingEnforced && hasBillingAccess && planForEntitlement ? planForEntitlement : org.plan;
  const features: PlanFeatures = org.billingEnforced && !hasBillingAccess
    ? {
        vendorPortal: false, rfq: false, bidSubmission: false, negotiations: false,
        budget: false, purchaseOrders: false, approvalWorkflow: false,
        advancedAnalytics: false, emailNotifications: false, reminders: false,
        auditLogs: false, rbac: false, mfa: false, whiteLabel: false,
      }
    : effectivePlan.code !== "ONBOARDING_PENDING"
      ? {
          vendorPortal: true, rfq: true, bidSubmission: true, negotiations: true,
          budget: true, purchaseOrders: true, approvalWorkflow: true,
          advancedAnalytics: true, emailNotifications: true, reminders: true,
          auditLogs: true, rbac: true, mfa: true,
          whiteLabel: effectivePlan.code === "ENTERPRISE" && effectivePlan.featureWhiteLabel,
        }
      : planToFeatures(effectivePlan);

  return {
    organizationId: org.id,
    planCode: org.billingEnforced && !hasBillingAccess ? null : effectivePlan.code,
    features,
    // Always prefer human-readable tenant name for portal chrome — never slug.
    organizationName: org.name,
    organizationSlug: org.slug,
    companyName:
      org.companyName &&
      org.companyName.trim().toLowerCase() !== org.slug.trim().toLowerCase()
        ? org.companyName
        : org.name,
    companyWebsite: org.companyWebsite?.trim() || null,
    billingEnforced: org.billingEnforced,
    hasBillingAccess,
    organizationStatus: org.status,
  };
}

export { activeOrganizationWhere, mergeActiveOrgWhere };
