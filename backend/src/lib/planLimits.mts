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
 * A newly paid subscription starts with a fresh monthly RFQ allowance. Keep
 * the normal Kolkata calendar reset, but exclude events from an earlier paid
 * subscription in the same calendar month. Only a period backed by a matching
 * successful provider payment can move the usage boundary forward.
 */
export async function getEffectiveMonthlyBidWindow(
  organizationId: string,
  now: Date = new Date(),
  db: Pick<typeof prisma, "organizationSubscription"> = prisma,
): Promise<MonthlyBidWindow> {
  const calendar = getKolkataMonthWindow(now);
  const subscriptions = await db.organizationSubscription.findMany({
    where: {
      organizationId,
      status: { in: ["ACTIVE", "SCHEDULED_CANCELLATION"] },
      razorpaySubscriptionId: { not: null },
      currentPeriodStart: { lte: now },
      currentPeriodEnd: { gt: now },
    },
    orderBy: { currentPeriodStart: "desc" },
    select: {
      currentPeriodStart: true,
      currentPeriodEnd: true,
      planPrice: { select: { amountMinor: true, currency: true, isApproved: true, razorpayPlanId: true, effectiveFrom: true } },
      payments: {
        where: { status: "SUCCEEDED", providerCreatedAt: { not: null } },
        select: { amountMinor: true, currency: true, providerCreatedAt: true, razorpayPaymentId: true },
      },
    },
  });
  const paid = subscriptions.find((subscription) => {
    const start = subscription.currentPeriodStart;
    const end = subscription.currentPeriodEnd;
    const price = subscription.planPrice;
    return Boolean(start && end && price && price.isApproved && price.amountMinor && price.amountMinor > 0 &&
      price.razorpayPlanId && price.effectiveFrom && price.effectiveFrom <= now &&
      subscription.payments.some((payment) =>
      payment.razorpayPaymentId?.trim() && payment.providerCreatedAt &&
      payment.providerCreatedAt >= start && payment.providerCreatedAt <= end &&
      payment.providerCreatedAt <= now && payment.amountMinor === price.amountMinor &&
      payment.currency === price.currency));
  });
  if (!paid?.currentPeriodStart) return calendar;
  const windowStart = new Date(Math.max(calendar.windowStart.getTime(), paid.currentPeriodStart.getTime()));
  const windowEnd = new Date(Math.min(calendar.windowEnd.getTime(), paid.currentPeriodEnd!.getTime()));
  return { ...calendar, windowStart, windowEnd, resetAt: windowEnd.toISOString() };
}

/**
 * Authoritative effective subscription policy resolver.
 * Applies the current WEBSITE_ALIGNED_V2 policy to every organization.
 */
export function resolveEffectivePolicy(org: OrgWithPlan): EffectivePolicy {
  const { plan } = org;
  const isEnterprise = plan.code === "ENTERPRISE";
  // Current customer policy also applies to legacy organizations. Historical
  // billing rows remain unchanged, but legacy metadata does not restore retired quotas.
  const commonFeatures: PlanFeatures = {
    ...planToFeatures(plan),
    whiteLabel: isEnterprise && plan.featureWhiteLabel,
  };

  const resolveEnterpriseOrOverride = (
    customUnlimited: boolean,
    customValue: number | null | undefined,
    planDefault: number | null | undefined,
    isEnterprisePlan: boolean,
  ): number | null => {
    if (customUnlimited) return null;
    if (customValue != null) return customValue;
    // Enterprise quotas are unlimited only when an organization explicitly
    // opts into that override. A missing plan limit must fail closed at zero.
    if (isEnterprisePlan && planDefault == null) return 0;
    return planDefault ?? null;
  };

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
  const storageMb = null;
  const monthlyBidLimit = plan.code === "BASIC"
    ? 250
    : plan.code === "BUSINESS"
      ? 500
      : isEnterprise
        ? null
        : (plan.monthlyBidLimit ?? null);
  const supportTier = null;

  return {
    policyVersion: "WEBSITE_ALIGNED_V2",
    supportTier,
    limits: {
      maxVendors: ["BASIC", "BUSINESS", "ENTERPRISE"].includes(plan.code) ? null : (plan.maxVendors ?? null),
      maxSuperAdmins,
      maxEmployees,
      monthlyBidLimit,
      storageMb,
    },
    features: commonFeatures,
  };
}

const BYTES_PER_MB = 1024n * 1024n;

async function loadOrgWithPlanInternal(
  organizationId: string,
  billingOnlyRead: boolean,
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
      if (billingOnlyRead) return org;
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

export async function loadOrgWithPlan(organizationId: string): Promise<OrgWithPlan> {
  return loadOrgWithPlanInternal(organizationId, false);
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
  tx: Pick<typeof prisma, "$executeRaw" | "organizationBidUsageEvent" | "organizationSubscription">,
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

  const win = org.billingEnforced
    ? await getEffectiveMonthlyBidWindow(organizationId, new Date(), tx)
    : getKolkataMonthWindow();
  if (limit != null) {
    const used = await tx.organizationBidUsageEvent.count({
      where: { organizationId, usageWindowKey: win.usageWindowKey, consumedAt: { gte: win.windowStart, lt: win.windowEnd } },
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
  options: { billingOnlyRead?: boolean } = {},
): Promise<PlanUsageSnapshot> {
  // Billing needs counts to explain the impact of a new plan after expiry.
  // This read option never grants feature access or relaxes the write guards.
  const org = await loadOrgWithPlanInternal(organizationId, options.billingOnlyRead === true);
  const { plan } = org;
  const effective = resolveEffectivePolicy(org);
  const win = org.billingEnforced
    ? await getEffectiveMonthlyBidWindow(organizationId)
    : getKolkataMonthWindow();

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
      where: { organizationId, usageWindowKey: win.usageWindowKey, consumedAt: { gte: win.windowStart, lt: win.windowEnd } },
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
