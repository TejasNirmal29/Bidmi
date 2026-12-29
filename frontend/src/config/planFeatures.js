/** Bidmi plan catalog — storage stored as MB, displayed as GB */

export const SUPPORT_TIER_OPTIONS = [
  { value: "24h", label: "24/hrs Support" },
  { value: "2h", label: "2/hrs Priority Support" },
  { value: "custom", label: "Customized Support" },
  { value: "48h", label: "48/hrs Support (Legacy)" },
  { value: "8x5", label: "8/5 Dedicated Support (Legacy)" },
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
    label: "Email Notifications (reserved; not plan-gated)",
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
    label: "RBAC plan flag (reserved; role checks apply to all plans)",
    group: "Security",
    baseline: true,
  },
  {
    key: "featureMfa",
    label: "MFA (Multi Factor Authentication)",
    group: "Security",
    baseline: false,
  },
];

/** Flags retained for compatibility and Platform administration, but not advertised as buyer entitlements. */
export const CUSTOMER_PLAN_FEATURE_DEFS = PLAN_FEATURE_DEFS.filter(
  ({ key }) => key !== "featureEmailNotifications" && key !== "featureRbac",
);

/**
 * Customer-facing quotas follow the active website-aligned policy, while each
 * feature remains tied to the same persisted Plan flag used by server-side
 * entitlement checks. Missing flags fail closed instead of being advertised.
 */
export function getCustomerPlanPolicy(plan) {
  const code = String(plan?.code ?? "").toUpperCase();
  if (!["BASIC", "BUSINESS", "ENTERPRISE"].includes(code)) return null;

  const enterpriseLimit = (key) => plan?.limits?.[key] ?? null;
  return {
    code,
    limits: {
      maxVendors: null,
      maxSuperAdmins: code === "BASIC" ? 1 : code === "BUSINESS" ? 2 : enterpriseLimit("maxSuperAdmins"),
      maxEmployees: code === "BASIC" ? 2 : code === "BUSINESS" ? 5 : enterpriseLimit("maxEmployees"),
      monthlyBidLimit: code === "BASIC" ? 250 : code === "BUSINESS" ? 500 : null,
      storageMb: null,
    },
    procurement: { included: true, unlimited: true },
    features: {
      ...Object.fromEntries(CUSTOMER_PLAN_FEATURE_DEFS.map(({ key }) => {
        const shortKey = key.replace(/^feature/, "");
        const sessionKey = shortKey ? shortKey[0].toLowerCase() + shortKey.slice(1) : key;
        return [key, plan?.features?.[key] === true || plan?.features?.[sessionKey] === true || plan?.[key] === true];
      })),
      featureWhiteLabel: false,
    },
  };
}

export function isCustomerPlanFeatureIncluded(plan, featureKey) {
  const policy = getCustomerPlanPolicy(plan);
  if (!policy) return plan?.features?.[featureKey] === true;
  return policy.features[featureKey] === true;
}

export function formatCustomerPlanLimit(plan, key) {
  const policy = getCustomerPlanPolicy(plan);
  const value = policy ? policy.limits[key] : plan?.limits?.[key];
  if (value === "Customized") return value;
  if (value == null) {
    const code = String(plan?.code ?? "").toUpperCase();
    if (code === "ENTERPRISE" && ["maxSuperAdmins", "maxEmployees"].includes(key)) {
      return "Custom limit required";
    }
    return policy ? "Unlimited" : "Not configured";
  }
  return new Intl.NumberFormat("en-IN").format(value);
}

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
  if (mb == null) return "Unlimited Secure Storage";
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
  const policy = getCustomerPlanPolicy(plan);
  const limits = policy?.limits ?? plan.limits ?? plan;
  const bullets = [
    `Vendors: ${formatLimit(limits.maxVendors)}`,
    `Super Admins: ${formatLimit(limits.maxSuperAdmins, { unlimitedLabel: "Customized" })}`,
    `Employees: ${formatLimit(limits.maxEmployees)}`,
    `Published Buyer RFQs per month: ${formatLimit(limits.monthlyBidLimit)}`,
  ];

  for (const def of CUSTOMER_PLAN_FEATURE_DEFS) {
    if (isCustomerPlanFeatureIncluded(plan, def.key)) bullets.push(def.label);
  }

  if (policy?.procurement.included) bullets.push("Iravya Procurement: Unlimited");
  return bullets;
}
