import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { PlanFeatures } from "@/modules/auth/interface.mts";
import {
  activeOrganizationWhere,
  mergeActiveOrgWhere,
} from "@/lib/orgGuard.mts";

export function planToFeatures(plan: {
  featureVendorPortal: boolean;
  featureRfq: boolean;
  featureBidSubmission: boolean;
  featureNegotiations: boolean;
  featureBudget: boolean;
  featurePurchaseOrders: boolean;
  featureApprovalWorkflow: boolean;
  featureAdvancedAnalytics: boolean;
  featureEmailNotifications: boolean;
  featureReminders: boolean;
  featureAuditLogs: boolean;
  featureRbac: boolean;
  featureMfa: boolean;
  featureWhiteLabel: boolean;
}): PlanFeatures {
  return {
    vendorPortal: plan.featureVendorPortal,
    rfq: plan.featureRfq,
    bidSubmission: plan.featureBidSubmission,
    negotiations: plan.featureNegotiations,
    budget: plan.featureBudget,
    purchaseOrders: plan.featurePurchaseOrders,
    approvalWorkflow: plan.featureApprovalWorkflow,
    advancedAnalytics: plan.featureAdvancedAnalytics,
    emailNotifications: plan.featureEmailNotifications,
    reminders: plan.featureReminders,
    auditLogs: plan.featureAuditLogs,
    rbac: plan.featureRbac,
    mfa: plan.featureMfa,
    whiteLabel: plan.featureWhiteLabel,
  };
}

export async function resolveOrgPlanContext(organizationId: string | null): Promise<{
  organizationId: string | null;
  planCode: string | null;
  features: PlanFeatures | null;
  /** Display name for the tenant — never use slug in buyer UI. */
  organizationName: string | null;
  organizationSlug: string | null;
  companyName: string | null;
  companyWebsite: string | null;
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

  return {
    organizationId: org.id,
    planCode: org.plan.code,
    features: planToFeatures(org.plan),
    // Always prefer human-readable tenant name for portal chrome — never slug.
    organizationName: org.name,
    organizationSlug: org.slug,
    companyName:
      org.companyName &&
      org.companyName.trim().toLowerCase() !== org.slug.trim().toLowerCase()
        ? org.companyName
        : org.name,
    companyWebsite: org.companyWebsite?.trim() || null,
  };
}

export { activeOrganizationWhere, mergeActiveOrgWhere };
