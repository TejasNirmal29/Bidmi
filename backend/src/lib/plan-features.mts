import type { PlanFeatures } from "@/modules/auth/interface.mts";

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
