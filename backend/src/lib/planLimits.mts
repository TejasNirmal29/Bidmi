import { AppError } from "@/middlewares/error.middleware.mts";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import type { Plan, Organization } from "@prisma/client.ts";
import { planToFeatures } from "@/lib/plan-features.mts";
import { resolveOrgPlanContext } from "@/lib/orgContext.mts";
import { mergeActiveOrgWhere } from "@/lib/orgGuard.mts";
import type { PlanFeatures } from "@/modules/auth/interface.mts";

export type OrgWithPlan = Organization & { plan: Plan };

export type PlanFeatureKey = keyof PlanFeatures;

export type EffectivePolicy = {
  policyVersion: string;
  supportTier: string | null;
  limits: {
    maxVendors: number | null;
    maxSuperAdmins: number | null;
    maxEmployees: number | null;
    monthlyBidLimit: number | null;
    storageMb: number | null;
  };
  features: PlanFeatures;
};

export type MonthlyBidWindow = {
  usageWindowKey: string;
  windowStart: Date;
  windowEnd: Date;
  resetAt: string;
};

export type PlanUsageSnapshot = {
  policyVersion: string;
  plan: {
    code: string;
    name: string;
    description: string | null;
    supportTier: string | null;
    limits: {
      maxVendors: number | null;
      maxSuperAdmins: number | null;
      maxEmployees: number | null;
      monthlyBidLimit: number | null;
      storageMb: number | null;
    };
    features: PlanFeatures;
  };
  usage: {
    vendors: number;
    superAdmins: number;
    employees: number;
    monthlyBids: number;
    storageUsedMb: number;
    storageUsedBytes: string;
  };
  remaining: {
    vendors: number | null;
    superAdmins: number | null;
    employees: number | null;
    monthlyBids: number | null;
    storageMb: number | null;
  };
  monthlyBidWindow: {
    usageWindowKey: string;
    resetAt: string;
  };
};

/**
 * Returns the Asia/Kolkata calendar-month window (YYYY-MM) and exact UTC boundaries.
 */
export function getKolkataMonthWindow(now: Date = new Date()): MonthlyBidWindow {
  const istOffsetMs = 330 * 60 * 1000; // UTC+05:30
  const istNow = new Date(now.getTime() + istOffsetMs);
  const year = istNow.getUTCFullYear();
  const month = istNow.getUTCMonth(); // 0-indexed
  const usageWindowKey = `${year}-${String(month + 1).padStart(2, "0")}`;
  const windowStart = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0) - istOffsetMs);
  const windowEnd = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0, 0) - istOffsetMs);
  return { usageWindowKey, windowStart, windowEnd, resetAt: windowEnd.toISOString() };
}

/**
 * Authoritative effective subscription policy resolver.
 * Preserves LEGACY_V1 grandfathered contracts while enforcing WEBSITE_ALIGNED_V2 for new/migrated orgs.
 */
export function resolveEffectivePolicy(org: OrgWithPlan): EffectivePolicy {
  const { plan } = org;
  const policyVersion = org.entitlementPolicyVersion || "WEBSITE_ALIGNED_V2";

  if (policyVersion === "LEGACY_V1") {
    const legacyDefaults: Record<string, { maxVendors: number | null; maxSuperAdmins: number | null; maxEmployees: number | null; storageMb: number | null; supportTier: string | null }> = {
      BASIC: { maxVendors: 25, maxSuperAdmins: 1, maxEmployees: 3, storageMb: null, supportTier: null },
      BUSINESS: { maxVendors: 1000, maxSuperAdmins: 2, maxEmployees: 10, storageMb: 51200, supportTier: "48h" },
      ENTERPRISE: { maxVendors: null, maxSuperAdmins: null, maxEmployees: null, storageMb: null, supportTier: "8x5" },
    };
    const d = legacyDefaults[plan.code];
    return {
      policyVersion: "LEGACY_V1",
      supportTier: d ? d.supportTier : plan.supportTier,
      limits: {
        maxVendors: d ? d.maxVendors : plan.maxVendors,
        maxSuperAdmins: d ? d.maxSuperAdmins : plan.maxSuperAdmins,
        maxEmployees: d ? d.maxEmployees : plan.maxEmployees,
        monthlyBidLimit: null,
        storageMb: d ? d.storageMb : plan.storageMb,
      },
      features: planToFeatures(plan),
    };
  }

  // WEBSITE_ALIGNED_V2: common procurement & security features enabled for all paid/trial plans
  const commonFeatures: PlanFeatures = plan.code === "ONBOARDING_PENDING"
    ? planToFeatures(plan)
    : {
        vendorPortal: true,
        rfq: true,
        bidSubmission: true,
        negotiations: true,
        budget: true,
        purchaseOrders: true,
        approvalWorkflow: true,
        advancedAnalytics: true,
        emailNotifications: true,
        reminders: true,
        auditLogs: true,
        rbac: true,
        mfa: true,
        whiteLabel: plan.featureWhiteLabel,
      };

  const resolveEnterpriseOrOverride = (
    customUnlimited: boolean,
    customValue: number | null | undefined,
    planDefault: number | null | undefined,
    isEnterprise: boolean,
  ): number | null => {
    if (customUnlimited) return null;
    if (customValue != null) return customValue;
    if (isEnterprise) {
      // Do not silently interpret missing Enterprise configuration as unlimited.
      return planDefault ?? 0;
    }
    return planDefault ?? null;
  };

  const isEnterprise = plan.code === "ENTERPRISE";
  const maxEmployees = resolveEnterpriseOrOverride(
    org.customEmployeesUnlimited,
    org.customMaxEmployees,
    plan.code === "BASIC" ? 2 : plan.code === "BUSINESS" ? 5 : plan.maxEmployees,
    isEnterprise,
  );
  const maxSuperAdmins = resolveEnterpriseOrOverride(
    org.customSuperAdminsUnlimited,
    org.customMaxSuperAdmins,
    plan.code === "BASIC" ? 1 : plan.code === "BUSINESS" ? 2 : plan.maxSuperAdmins,
    isEnterprise,
  );
  const storageMb = org.customStorageUnlimited
    ? null
    : (org.customStorageMb ?? plan.storageMb ?? null);
  const monthlyBidLimit = plan.code === "BASIC"
    ? 250
    : plan.code === "BUSINESS"
      ? 500
      : isEnterprise
        ? null
        : (plan.monthlyBidLimit ?? null);
  const supportTier = isEnterprise ? "2h" : (plan.code === "BASIC" || plan.code === "BUSINESS" ? "24h" : plan.supportTier);

  return {
    policyVersion: "WEBSITE_ALIGNED_V2",
    supportTier,
    limits: {
      maxVendors: null, // Unlimited vendors for all plans under WEBSITE_ALIGNED_V2
      maxSuperAdmins,
      maxEmployees,
      monthlyBidLimit,
      storageMb,
    },
    features: commonFeatures,
  };
}

const BYTES_PER_MB = 1024n * 1024n;

export async function loadOrgWithPlan(
  organizationId: string,
): Promise<OrgWithPlan> {
  // activeOrganizationWhere — soft-deleted orgs cannot use plan quotas
  const org = await prisma.organization.findFirst({
    where: mergeActiveOrgWhere({ id: organizationId }),
    include: { plan: true },
  });
  if (!org) throw new AppError("Organization not found", 404);
  if (org.status === "SUSPENDED") {
    throw new AppError("Organization is suspended", 403);
  }
  if (org.billingEnforced) {
    const billing = await resolveOrgPlanContext(organizationId);
    if (!billing.hasBillingAccess || !billing.planCode) {
      throw new AppError("An active subscription or approved trial is required to access this feature.", 402);
    }
    if (billing.planCode !== org.plan.code) {
      const effectivePlan = await prisma.plan.findUnique({ where: { code: billing.planCode } });
      if (!effectivePlan) throw new AppError("The effective subscription plan is unavailable.", 403);
      return { ...org, plan: effectivePlan };
    }
  }
  return org;
}

function remainingOf(limit: number | null, used: number): number | null {
  if (limit == null) return null;
  return Math.max(0, Number((limit - used).toFixed(3)));
}

export async function withOrgQuotaLock<T>(
  organizationId: string,
  quota: "vendors" | "employees" | "admins",
  fn: () => Promise<T>,
): Promise<T> {
  return withOrgQuotaLocks(organizationId, [quota], fn);
}

export async function withOrgQuotaLocks<T>(
  organizationId: string,
  quotas: readonly ("vendors" | "employees" | "admins")[],
  fn: () => Promise<T>,
): Promise<T> {
  const orderedQuotas = [...new Set(quotas)].sort();
  return prisma.$transaction(async (tx) => {
    for (const quota of orderedQuotas) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${organizationId}:${quota}`}))`;
    }
    return fn();
  });
}

export async function assertCanAddVendor(
  organizationId: string,
  additional = 1,
): Promise<void> {
  const org = await loadOrgWithPlan(organizationId);
  const effective = resolveEffectivePolicy(org);
  if (effective.limits.maxVendors == null) return;
  const count = await prisma.vendor.count({
    where: { organizationId, status: { not: "BLACKLISTED" } },
  });
  if (count + additional > effective.limits.maxVendors) {
    throw new AppError(
      `${org.plan.name} plan allows ${effective.limits.maxVendors} vendors. Upgrade to add more.`,
      403,
    );
  }
}

export async function assertCanAddEmployee(
  organizationId: string,
  additional = 1,
): Promise<void> {
  const org = await loadOrgWithPlan(organizationId);
  const effective = resolveEffectivePolicy(org);
  if (effective.limits.maxEmployees == null) return;
  const count = await prisma.user.count({
    where: {
      organizationId,
      role: "BUYER",
      isActive: true,
      buyerPermission: { not: "PROCUREMENT_ADMIN" },
    },
  });
  if (count + additional > effective.limits.maxEmployees) {
    throw new AppError(
      `${org.plan.name} plan allows ${effective.limits.maxEmployees} employees (currently ${count}). Upgrade to add more.`,
      403,
    );
  }
}

export async function assertCanAddSuperAdmin(
  organizationId: string,
): Promise<void> {
  const org = await loadOrgWithPlan(organizationId);
  const effective = resolveEffectivePolicy(org);
  if (effective.limits.maxSuperAdmins == null) return;
  const count = await prisma.user.count({
    where: {
      organizationId,
      role: "BUYER",
      isActive: true,
      buyerPermission: "PROCUREMENT_ADMIN",
    },
  });
  if (count >= effective.limits.maxSuperAdmins) {
    throw new AppError(
      `${org.plan.name} plan allows ${effective.limits.maxSuperAdmins} org admins (currently ${count}). Upgrade to add more.`,
      403,
    );
  }
}

export async function assertFeature(
  organizationId: string,
  feature: PlanFeatureKey,
): Promise<void> {
  const org = await loadOrgWithPlan(organizationId);
  const map = resolveEffectivePolicy(org).features;
  if (!map[feature]) {
    throw new AppError(
      `${feature} is not included in the ${org.plan.name} plan. Upgrade your plan.`,
      403,
    );
  }
}

export async function hasFeature(
  organizationId: string,
  feature: PlanFeatureKey,
): Promise<boolean> {
  const org = await loadOrgWithPlan(organizationId);
  return resolveEffectivePolicy(org).features[feature];
}

export async function reserveStorageBytes(
  organizationId: string,
  additionalBytes: number,
): Promise<void> {
  if (additionalBytes <= 0) return;
  const org = await loadOrgWithPlan(organizationId);
  const effective = resolveEffectivePolicy(org);
  const delta = BigInt(additionalBytes);

  if (effective.limits.storageMb == null) {
    await prisma.organization.update({
      where: { id: organizationId },
      data: { storageUsedBytes: { increment: delta } },
    });
    return;
  }

  const max = BigInt(effective.limits.storageMb) * BYTES_PER_MB;
  const updated = await prisma.$executeRaw`
    UPDATE "organizations"
    SET "storageUsedBytes" = "storageUsedBytes" + ${delta}
    WHERE "id" = ${organizationId}
      AND "storageUsedBytes" + ${delta} <= ${max}
  `;

  if (Number(updated) === 0) {
    throw new AppError(
      `Storage quota exceeded (${effective.limits.storageMb} MB on ${org.plan.name}).`,
      403,
    );
  }
}

export async function decrementStorageUsed(
  organizationId: string,
  bytes: number,
): Promise<void> {
  if (bytes <= 0) return;
  const delta = BigInt(bytes);
  await prisma.$executeRaw`
    UPDATE "organizations"
    SET "storageUsedBytes" = GREATEST(0::bigint, "storageUsedBytes" - ${delta})
    WHERE "id" = ${organizationId}
  `;
}

export function bytesToStorageMb(bytes: bigint | number): number {
  const b = typeof bytes === "bigint" ? bytes : BigInt(bytes);
  const whole = b / BYTES_PER_MB;
  const thousandths = (b % BYTES_PER_MB) * 1000n / BYTES_PER_MB;
  return Number(whole) + Number(thousandths) / 1000;
}

/**
 * Atomically consumes 1 monthly published-RFQ allowance for the organization in Asia/Kolkata calendar month.
 * Idempotent per (organizationId, rfqId): duplicate requests or re-publishing an already-counted RFQ consume 0.
 * Must be called inside the same database transaction as RFQ publication so both commit or roll back together.
 */
export async function assertAndConsumeMonthlyBidQuota(
  tx: Pick<typeof prisma, "$executeRaw" | "organizationBidUsageEvent">,
  organizationId: string,
  rfqId: string,
): Promise<void> {
  const org = await loadOrgWithPlan(organizationId);
  const effective = resolveEffectivePolicy(org);
  const limit = effective.limits.monthlyBidLimit;

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${organizationId}:bids`}))`;

  const existing = await tx.organizationBidUsageEvent.findUnique({
    where: { organizationId_rfqId: { organizationId, rfqId } },
    select: { id: true },
  });
  if (existing) return;

  const win = getKolkataMonthWindow();
  if (limit != null) {
    const used = await tx.organizationBidUsageEvent.count({
      where: { organizationId, usageWindowKey: win.usageWindowKey },
    });
    if (used >= limit) {
      throw new AppError(
        `Monthly published RFQ allowance reached (${used}/${limit} on ${org.plan.name}). Next reset: ${win.resetAt}.`,
        403,
      );
    }
  }

  await tx.organizationBidUsageEvent.create({
    data: {
      organizationId,
      rfqId,
      usageWindowKey: win.usageWindowKey,
    },
  });
}

export async function getPlanUsage(
  organizationId: string,
): Promise<PlanUsageSnapshot> {
  const org = await loadOrgWithPlan(organizationId);
  const { plan } = org;
  const effective = resolveEffectivePolicy(org);
  const win = getKolkataMonthWindow();

  const [vendors, superAdmins, employees, monthlyBids] = await Promise.all([
    prisma.vendor.count({
      where: { organizationId, status: { not: "BLACKLISTED" } },
    }),
    prisma.user.count({
      where: {
        organizationId,
        role: "BUYER",
        isActive: true,
        buyerPermission: "PROCUREMENT_ADMIN",
      },
    }),
    prisma.user.count({
      where: {
        organizationId,
        role: "BUYER",
        isActive: true,
        buyerPermission: { not: "PROCUREMENT_ADMIN" },
      },
    }),
    prisma.organizationBidUsageEvent.count({
      where: { organizationId, usageWindowKey: win.usageWindowKey },
    }),
  ]);

  const storageUsedMb = bytesToStorageMb(org.storageUsedBytes);

  return {
    policyVersion: effective.policyVersion,
    plan: {
      code: plan.code,
      name: plan.name,
      description: plan.description,
      supportTier: effective.supportTier,
      limits: effective.limits,
      features: effective.features,
    },
    usage: {
      vendors,
      superAdmins,
      employees,
      monthlyBids,
      storageUsedMb,
      storageUsedBytes: org.storageUsedBytes.toString(),
    },
    remaining: {
      vendors: remainingOf(effective.limits.maxVendors, vendors),
      superAdmins: remainingOf(effective.limits.maxSuperAdmins, superAdmins),
      employees: remainingOf(effective.limits.maxEmployees, employees),
      monthlyBids: remainingOf(effective.limits.monthlyBidLimit, monthlyBids),
      storageMb: remainingOf(effective.limits.storageMb, storageUsedMb),
    },
    monthlyBidWindow: {
      usageWindowKey: win.usageWindowKey,
      resetAt: win.resetAt,
    },
  };
}
