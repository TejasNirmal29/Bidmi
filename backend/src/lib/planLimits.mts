import { AppError } from "@/middlewares/error.middleware.mts";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import type { Plan, Organization } from "@prisma/client.ts";
import { planToFeatures } from "@/lib/plan-features.mts";
import { resolveOrgPlanContext } from "@/lib/orgContext.mts";
import { mergeActiveOrgWhere } from "@/lib/orgGuard.mts";
import type { PlanFeatures } from "@/modules/auth/interface.mts";

export type OrgWithPlan = Organization & { plan: Plan };

export type PlanFeatureKey = keyof PlanFeatures;

export type PlanUsageSnapshot = {
  plan: {
    code: string;
    name: string;
    description: string | null;
    supportTier: string | null;
    limits: {
      maxVendors: number | null;
      maxSuperAdmins: number | null;
      maxEmployees: number | null;
      storageMb: number | null;
    };
    features: PlanFeatures;
  };
  usage: {
    vendors: number;
    superAdmins: number;
    employees: number;
    storageUsedMb: number;
    storageUsedBytes: string;
  };
  remaining: {
    vendors: number | null;
    superAdmins: number | null;
    employees: number | null;
    storageMb: number | null;
  };
};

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
  if (org.plan.maxVendors == null) return;
  const count = await prisma.vendor.count({
    where: { organizationId, status: { not: "BLACKLISTED" } },
  });
  if (count + additional > org.plan.maxVendors) {
    throw new AppError(
      `${org.plan.name} plan allows ${org.plan.maxVendors} vendors. Upgrade to add more.`,
      403,
    );
  }
}

export async function assertCanAddEmployee(
  organizationId: string,
  additional = 1,
): Promise<void> {
  const org = await loadOrgWithPlan(organizationId);
  if (org.plan.maxEmployees == null) return;
  const count = await prisma.user.count({
    where: {
      organizationId,
      role: "BUYER",
      isActive: true,
      buyerPermission: { not: "PROCUREMENT_ADMIN" },
    },
  });
  if (count + additional > org.plan.maxEmployees) {
    throw new AppError(
      `${org.plan.name} plan allows ${org.plan.maxEmployees} users. Upgrade to add more.`,
      403,
    );
  }
}

export async function assertCanAddSuperAdmin(
  organizationId: string,
): Promise<void> {
  const org = await loadOrgWithPlan(organizationId);
  if (org.plan.maxSuperAdmins == null) return;
  const count = await prisma.user.count({
    where: {
      organizationId,
      role: "BUYER",
      isActive: true,
      buyerPermission: "PROCUREMENT_ADMIN",
    },
  });
  if (count >= org.plan.maxSuperAdmins) {
    throw new AppError(
      `${org.plan.name} plan allows ${org.plan.maxSuperAdmins} org admins. Upgrade to add more.`,
      403,
    );
  }
}

export async function assertFeature(
  organizationId: string,
  feature: PlanFeatureKey,
): Promise<void> {
  const org = await loadOrgWithPlan(organizationId);
  const map = planToFeatures(org.plan);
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
  return planToFeatures(org.plan)[feature];
}

export async function reserveStorageBytes(
  organizationId: string,
  additionalBytes: number,
): Promise<void> {
  if (additionalBytes <= 0) return;
  const org = await loadOrgWithPlan(organizationId);
  const delta = BigInt(additionalBytes);

  if (org.plan.storageMb == null) {
    await prisma.organization.update({
      where: { id: organizationId },
      data: { storageUsedBytes: { increment: delta } },
    });
    return;
  }

  const max = BigInt(org.plan.storageMb) * BYTES_PER_MB;
  const updated = await prisma.$executeRaw`
    UPDATE "organizations"
    SET "storageUsedBytes" = "storageUsedBytes" + ${delta}
    WHERE "id" = ${organizationId}
      AND "storageUsedBytes" + ${delta} <= ${max}
  `;

  if (Number(updated) === 0) {
    throw new AppError(
      `Storage quota exceeded (${org.plan.storageMb} MB on ${org.plan.name}).`,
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

export async function getPlanUsage(
  organizationId: string,
): Promise<PlanUsageSnapshot> {
  const org = await loadOrgWithPlan(organizationId);
  const { plan } = org;

  const [vendors, superAdmins, employees] = await Promise.all([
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
  ]);

  const storageUsedMb = bytesToStorageMb(org.storageUsedBytes);

  return {
    plan: {
      code: plan.code,
      name: plan.name,
      description: plan.description,
      supportTier: plan.supportTier,
      limits: {
        maxVendors: plan.maxVendors,
        maxSuperAdmins: plan.maxSuperAdmins,
        maxEmployees: plan.maxEmployees,
        storageMb: plan.storageMb,
      },
      features: planToFeatures(plan),
    },
    usage: {
      vendors,
      superAdmins,
      employees,
      storageUsedMb,
      storageUsedBytes: org.storageUsedBytes.toString(),
    },
    remaining: {
      vendors: remainingOf(plan.maxVendors, vendors),
      superAdmins: remainingOf(plan.maxSuperAdmins, superAdmins),
      employees: remainingOf(plan.maxEmployees, employees),
      storageMb: remainingOf(plan.storageMb, storageUsedMb),
    },
  };
}
