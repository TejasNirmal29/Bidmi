class Constants {
  static PLAN_LIMITS = {
    BASIC: { maxUsers: 0, maxManagers: 1 },
    PLUS: { maxUsers: 5, maxManagers: 2 },
    PRO: { maxUsers: 50, maxManagers: 5 },
  } as const;

  static PAGINATION = {
    DEFAULT_PAGE: 1,
    DEFAULT_LIMIT: 10,
    MAX_MENU_LIMIT: 200,
    MAX_LIMIT: 100,
  } as const;
  static MAIL_TYPE = {
    FORGOT_PASS_OTP: "forget_pass_otp",
    WELCOME_INVITATION: "invitation",
    VERIFY_ACCOUNT_OTP: "verify_account_otp",
  } as const;
  static MAX_FILE_SIZE = 2 * 1024 * 1024;
  static ALLOWED_EXTENSIONS = new Set([
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".svg",
  ]);
}

export default Constants;

// // ─── Bcrypt ───────────────────────────────────────────────────────────────────
// export const BCRYPT_SALT_ROUNDS = 12;

// ─── Rate limiting ────────────────────────────────────────────────────────────
export const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const AUTH_RATE_LIMIT_MAX = 10; // per window per IP
export const FORGOT_PASSWORD_RATE_LIMIT_MAX = 5;

// ─── Session store key prefix ─────────────────────────────────────────────────
export const SESSION_CLEANUP_BATCH = 500;

export const REFRESH_TOKEN_EXPIRY_SECONDS = 60 * 60 * 24 * 30; // 30 days
export const ACCESS_TOKEN_EXPIRY_SECONDS = 60 * 15; // 15 minutes
export const PASSWORD_RESET_TOKEN_EXPIRY_SECONDS = 60 * 30; // 30 minutes
export const MFA_PENDING_TOKEN_EXPIRY_SECONDS = 60 * 10; // 10 minutes

// ─── Audit action constants ───────────────────────────────────────────────────
// Convention: "<ModelName>.<PastTenseVerb>"
// Stored as plain strings in AuditLog.action — no DB enum needed,
// which keeps migrations simple when new actions are added.

export const AUDIT = {
  // ── Auth ──────────────────────────────────────────────────────────────────
  USER_LOGIN: "User.LoggedIn",
  USER_LOGOUT: "User.LoggedOut",
  USER_LOGOUT_ALL: "User.LoggedOutAllDevices",
  TOKEN_REFRESHED: "User.TokenRefreshed",
  PASSWORD_RESET_REQUESTED: "User.PasswordResetRequested",
  PASSWORD_RESET_COMPLETED: "User.PasswordResetCompleted",
  PASSWORD_CHANGED: "User.PasswordChanged",
  USER_UPDATED: "User.Updated",
  MFA_ENABLED: "User.MfaEnabled",
  MFA_DISABLED: "User.MfaDisabled",
  MFA_VERIFY_SUCCESS: "User.MfaVerifySuccess",
  MFA_VERIFY_FAILED: "User.MfaVerifyFailed",
  MFA_POLICY_UPDATED: "User.MfaPolicyUpdated",
  PLATFORM_OPERATOR_CREATED: "User.PlatformOperatorCreated",
  FIRST_PLATFORM_SUPER_ADMIN_BOOTSTRAPPED: "Security.FirstPlatformSuperAdminBootstrapped",
  ANNUAL_PLAN_REQUESTED: "Billing.AnnualPlanRequested",
  ANNUAL_PLAN_REQUEST_FULFILLED: "Billing.AnnualPlanRequestFulfilled",
  ANNUAL_PLAN_REQUEST_CANCELLED: "Billing.AnnualPlanRequestCancelled",

  // ── RFQ ───────────────────────────────────────────────────────────────────
  RFQ_CREATED: "Rfq.Created",
  RFQ_UPDATED: "Rfq.Updated",
  RFQ_PUBLISHED: "Rfq.Published",
  RFQ_OPENED: "Rfq.Opened",
  RFQ_CANCELLED: "Rfq.Cancelled",
  RFQ_DELETED: "Rfq.Deleted",
  RFQ_AWARDED: "Rfq.Awarded",
  RFQ_CLOSED: "Rfq.Closed",
  RFQ_MOVED_TO_EVALUATION: "Rfq.MovedToEvaluation",
  RFQ_BIDDING_REOPENED: "Rfq.BiddingReopened",
  RFQ_REOPENED_FOR_REEVALUATION: "Rfq.ReopenedForReevaluation",
  RFQ_COMPLETED: "Rfq.Completed",

  // ── Bid ranking / evaluation ────────────────────────────────────────────────
  BID_RANKINGS_COMPUTED: "BidRanking.Computed",
  BID_RANKINGS_SAVED: "BidRanking.Saved",
  BID_RANKINGS_APPROVED: "BidRanking.Approved",
  BID_RANKINGS_PUBLISHED: "BidRanking.Published",
  BID_RANKING_SCORES_UPDATED: "BidRanking.ScoresUpdated",
  BID_RANKING_OVERRIDDEN: "BidRanking.Overridden",
  BID_VENDOR_REJECTED: "BidRanking.VendorRejected",
  BID_VENDOR_DISQUALIFIED: "BidRanking.VendorDisqualified",

  // ── Quotation ─────────────────────────────────────────────────────────────
  QUOTATION_SUBMITTED: "Quotation.Submitted",
  QUOTATION_REVISED: "Quotation.Revised",
  QUOTATION_WITHDRAWN: "Quotation.Withdrawn",

  // ── Negotiation ───────────────────────────────────────────────────────────
  NEGOTIATION_OPENED: "Negotiation.Opened",
  NEGOTIATION_ACCEPTED: "Negotiation.Accepted",
  NEGOTIATION_REJECTED: "Negotiation.Rejected",
  NEGOTIATION_CLOSED: "Negotiation.Closed",
  NEGOTIATION_MESSAGE_SENT: "Negotiation.MessageSent",

  // ── Clarification ─────────────────────────────────────────────────────────
  CLARIFICATION_ASKED: "Clarification.Asked",
  CLARIFICATION_ANSWERED: "Clarification.Answered",

  // ── Price Revision ────────────────────────────────────────────────────────
  PRICE_REVISION_REQUESTED: "PriceRevision.Requested",
  PRICE_REVISION_COMPLETED: "PriceRevision.Completed",
  PRICE_REVISION_EXPIRED: "PriceRevision.Expired",

  // ── Purchase Order ────────────────────────────────────────────────────────
  PO_CREATED: "PurchaseOrder.Created",
  PO_ISSUED: "PurchaseOrder.Issued",
  PO_ACKNOWLEDGED: "PurchaseOrder.Acknowledged",
  PO_DELIVERED: "PurchaseOrder.Delivered",
  PO_CANCELLED: "PurchaseOrder.Cancelled",

  // ── Vendor ────────────────────────────────────────────────────────────────
  VENDOR_CREATED: "Vendor.Created",
  VENDOR_UPDATED: "Vendor.Updated",
  VENDOR_ACTIVATED: "Vendor.Activated",
  VENDOR_DEACTIVATED: "Vendor.Deactivated",
  VENDOR_BLACKLISTED: "Vendor.Blacklisted",
  VENDOR_INVITED: "Vendor.Invited",

  PLATFORM_CONFIG_UPDATED: "PlatformConfig.Updated",

  // ── Platform / plans / orgs ─────────────────────────────────────────────────
  PLAN_CREATED: "Plan.Created",
  PLAN_UPDATED: "Plan.Updated",
  PLAN_ASSIGNED: "Plan.Assigned",
  ORG_CREATED: "Organization.Created",
  ORG_UPDATED: "Organization.Updated",
  ORG_SUSPENDED: "Organization.Suspended",
  ORG_ACTIVATED: "Organization.Activated",
  ORG_SOFT_DELETED: "Organization.SoftDeleted",
  ORG_RESTORED: "Organization.Restored",
  ENTERPRISE_INQUIRY_STATUS_UPDATED: "EnterpriseInquiry.StatusUpdated",

  BUDGET_CREATED: "Budget.Created",
  BUDGET_UPDATED: "Budget.Updated",
  BUDGET_DELETED: "Budget.Deleted",
  BUDGET_COMMITTED: "Budget.Committed",
  BUDGET_SPENT: "Budget.Spent",
  BUDGET_RELEASED: "Budget.Released",

  // ── Iravya Procurement ─────────────────────────────────────────────────────
  IRAVYA_REQUEST_CREATED: "IravyaServiceRequest.Created",
  IRAVYA_REQUEST_UPDATED: "IravyaServiceRequest.Updated",
  IRAVYA_REQUEST_SUBMITTED: "IravyaServiceRequest.Submitted",
  IRAVYA_REQUEST_APPROVED: "IravyaServiceRequest.Approved",
  IRAVYA_REQUEST_CHANGES_REQUESTED: "IravyaServiceRequest.ChangesRequested",
  IRAVYA_REQUEST_REJECTED: "IravyaServiceRequest.Rejected",
  IRAVYA_REQUEST_SENT: "IravyaServiceRequest.SentToRipl",
  IRAVYA_REQUEST_DELIVERY_FAILED: "IravyaServiceRequest.DeliveryFailed",
  IRAVYA_OFFERS_RECEIVED: "IravyaServiceRequest.OffersReceived",
  IRAVYA_OFFER_SELECTED: "IravyaServiceRequest.OfferSelected",
  IRAVYA_REQUEST_STATUS_UPDATED: "IravyaServiceRequest.StatusUpdated",
  IRAVYA_MESSAGE_SENT: "IravyaServiceRequest.MessageSent",
  IRAVYA_SUBSCRIPTION_UPDATED: "IravyaProcurementSubscription.Updated",
} as const;

/**
 * Union of every valid audit action string.
 * Use this as the `action` parameter type in AuditService and repositories
 * so typos are caught at compile time.
 */
export type AuditAction = (typeof AUDIT)[keyof typeof AUDIT];
