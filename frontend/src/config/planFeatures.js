/** Bidmi plan catalog — storage stored as MB, displayed as GB */

export const SUPPORT_TIER_OPTIONS = [
  { value: "48h", label: "48/hrs Support" },
  { value: "24h", label: "24/hrs Support" },
  { value: "8x5", label: "8/5 Dedicated Support" },
  { value: "custom", label: "Customized Support" },
];

export const PLAN_FEATURE_DEFS = [
  {
    key: "featureVendorPortal",
    label: "Vendor Portal",
    group: "Core",
    baseline: true,
  },
  {
    key: "featureRfq",
    label: "RFQ / Bidding",
    group: "Core",
    baseline: true,
  },
  {
    key: "featureBidSubmission",
    label: "Bid Submission",
    group: "Core",
    baseline: true,
  },
  {
    key: "featureNegotiations",
    label: "Negotiations",
    group: "Core",
    baseline: true,
  },
  {
    key: "featureBudget",
    label: "Budgetary",
    group: "Procurement",
    baseline: true,
  },
  {
    key: "featurePurchaseOrders",
    label: "Purchase Orders",
    group: "Procurement",
    baseline: false,
  },
  {
    key: "featureApprovalWorkflow",
    label: "Approval Workflow",
    group: "Procurement",
    baseline: true,
  },
  {
    key: "featureAdvancedAnalytics",
    label: "Advanced Analytics",
    group: "Analytics",
    baseline: false,
  },
  {
    key: "featureEmailNotifications",
    label: "Email Notifications",
    group: "Platform",
    baseline: true,
  },
  {
    key: "featureReminders",
    label: "Reminders",
    group: "Platform",
    baseline: true,
  },
  {
    key: "featureAuditLogs",
    label: "Audit Logs",
    group: "Platform",
    baseline: true,
  },
  {
    key: "featureRbac",
    label: "Role-Based Access",
    group: "Security",
    baseline: true,
  },
  {
    key: "featureMfa",
    label: "MFA (Multi Factor Authentication)",
    group: "Security",
    baseline: false,
  },
  {
    key: "featureWhiteLabel",
    label: "White Label",
    group: "Branding",
    baseline: false,
  },
];

/** Session feature keys (JWT) ↔ plan boolean fields */
export const SESSION_FEATURE_KEYS = [
  "vendorPortal",
  "rfq",
  "bidSubmission",
  "negotiations",
  "budget",
  "purchaseOrders",
  "approvalWorkflow",
  "advancedAnalytics",
  "emailNotifications",
  "reminders",
  "auditLogs",
  "rbac",
  "mfa",
  "whiteLabel",
];

export function formatSupportTier(tier) {
  const found = SUPPORT_TIER_OPTIONS.find((o) => o.value === tier);
  return found?.label ?? tier ?? "—";
}

/** Display helper: MB from API → human GB label */
export function formatStorageFromMb(mb) {
  if (mb == null) return "Customized";
  const gb = mb / 1024;
  if (gb >= 1024) return `${Math.round((gb / 1024) * 10) / 10} TB Secure Storage`;
  const rounded = Number.isInteger(gb) ? gb : Math.round(gb * 10) / 10;
  return `${rounded} GB Secure Storage`;
}

export function mbToGbInput(mb) {
  if (mb == null || mb === undefined) return undefined;
  return mb / 1024;
}

export function gbInputToMb(gb) {
  if (gb == null || gb === undefined || gb === "") return null;
  return Math.round(Number(gb) * 1024);
}

export function formatLimit(value, { unlimitedLabel = "Unlimited", suffix = "" } = {}) {
  if (value == null) return unlimitedLabel;
  return `${value}${suffix}`;
}

export function planFeatureBullets(plan) {
  if (!plan) return [];
  const bullets = [
    `Vendors: ${formatLimit(plan.maxVendors)}`,
    `Super Admins: ${formatLimit(plan.maxSuperAdmins, { unlimitedLabel: "Customized" })}`,
    `Employees: ${formatLimit(plan.maxEmployees)}`,
  ];

  for (const def of PLAN_FEATURE_DEFS) {
    if (plan[def.key]) bullets.push(def.label);
  }

  bullets.push(formatSupportTier(plan.supportTier));
  bullets.push(formatStorageFromMb(plan.storageMb));
  return bullets;
}
