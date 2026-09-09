/** Shared domain enums — keep aligned with backend/prisma/schema.prisma */

export const UserRole = {
  PLATFORM_SUPER_ADMIN: "PLATFORM_SUPER_ADMIN",
  BUYER: "BUYER",
  VENDOR: "VENDOR",
};

export const OrganizationStatus = {
  ACTIVE: "ACTIVE",
  SUSPENDED: "SUSPENDED",
  TRIAL: "TRIAL",
};

export const PlanFeatureKey = {
  vendorPortal: "vendorPortal",
  rfq: "rfq",
  bidSubmission: "bidSubmission",
  negotiations: "negotiations",
  budget: "budget",
  purchaseOrders: "purchaseOrders",
  approvalWorkflow: "approvalWorkflow",
  advancedAnalytics: "advancedAnalytics",
  emailNotifications: "emailNotifications",
  reminders: "reminders",
  auditLogs: "auditLogs",
  rbac: "rbac",
  mfa: "mfa",
  whiteLabel: "whiteLabel",
};

export const BuyerPermission = {
  PROCUREMENT_ADMIN: "PROCUREMENT_ADMIN",
  PROCUREMENT_STAFF: "PROCUREMENT_STAFF",
  VIEWER: "VIEWER",
};

export const RfqStatus = {
  DRAFT: "DRAFT",
  PUBLISHED: "PUBLISHED",
  CLARIFICATION: "CLARIFICATION",
  OPEN: "OPEN",
  CLOSED: "CLOSED",
  EVALUATION: "EVALUATION",
  NEGOTIATION: "NEGOTIATION",
  FINAL_EVALUATION: "FINAL_EVALUATION",
  AWARD_RECOMMENDATION: "AWARD_RECOMMENDATION",
  AWARDED: "AWARDED",
  CONTRACTING: "CONTRACTING",
  COMPLETED: "COMPLETED",
  RE_EVALUATION: "RE_EVALUATION",
  CANCELLED: "CANCELLED",
};

export const QuotationStatus = {
  DRAFT: "DRAFT",
  SUBMITTED: "SUBMITTED",
  REVISED: "REVISED",
  WITHDRAWN: "WITHDRAWN",
};

export const TimerUnit = {
  HOURS: "HOURS",
  DAYS: "DAYS",
};
