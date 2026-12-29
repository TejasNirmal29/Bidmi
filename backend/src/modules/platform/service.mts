import { randomUUID } from "node:crypto";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import PasswordService from "@/lib/brcypt.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import AuditService from "@/utils/audit.service.mts";
import { AUDIT } from "@/constants/main.mts";
import {
  BuyerPermission,
  OrganizationStatus,
  UserRole,
  type Prisma,
} from "@prisma/client";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import type {
  CreateOrganizationDtoType,
  UpdateOrganizationDtoType,
  CreatePlanDtoType,
  UpdatePlanDtoType,
  DuplicatePlanDtoType,
  CreatePlatformOperatorDtoType,
  UpdatePlatformOperatorDtoType,
  PlatformAuditQueryDtoType,
  ListOrganizationsQueryDtoType,
  SoftDeleteOrganizationDtoType,
  PlanPricingInputType,
} from "./dto.mts";
import { mergeActiveOrgWhere } from "@/lib/orgGuard.mts";
import { assertDirectPlanAssignment, resolvePlatformAccessUntil } from "./plan-assignment-policy.mts";
import { readRazorpayConfig } from "@/modules/billing/providers/razorpay/config.mts";
import { RazorpayHttpProvider } from "@/modules/billing/providers/razorpay/razorpay-provider.mts";
import { PlatformPlanPricingService } from "@/modules/billing/platform/plan-pricing.service.mts";

const BYTES_PER_MB = 1024n * 1024n;
function sameInstant(left: Date | null | undefined, right: Date | null | undefined) {
  return (left?.getTime() ?? null) === (right?.getTime() ?? null);
}

const PROCUREMENT_PLAN_DEFAULTS: Record<string, {
  tier: "UNIVERSAL";
  monthlyRequestLimit: null;
  offerTiers: string[];
}> = {
  BASIC: { tier: "UNIVERSAL", monthlyRequestLimit: null, offerTiers: ["L1", "L2", "L3"] },
  BUSINESS: { tier: "UNIVERSAL", monthlyRequestLimit: null, offerTiers: ["L1", "L2", "L3"] },
  ENTERPRISE: { tier: "UNIVERSAL", monthlyRequestLimit: null, offerTiers: ["L1", "L2", "L3"] },
};

async function listPlansWithBillingAndProcurement() {
  const plans = await prisma.plan.findMany({
    where: { isInternal: false },
    include: {
      _count: {
        select: { organizations: true },
      },
    },
    orderBy: [{ sortOrder: "asc" }, { isActive: "desc" }, { code: "asc" }],
  });
  if (!plans.length) return plans;
  const ids = plans.map((plan) => plan.id);
  const [entitlements, prices] = await Promise.all([
    prisma.$queryRaw<Array<{ planId: string; enabled: boolean; tier: string; monthlyRequestLimit: number | null; catalogIndustries: string[]; allowVendorNameVisibility: boolean; offerTiers: string[] }>>`
      SELECT "planId", enabled, tier::text AS tier, "monthlyRequestLimit", "catalogIndustries", "allowVendorNameVisibility", "offerTiers"
      FROM plan_procurement_entitlements WHERE "planId" = ANY(${ids}::text[])
    `,
    prisma.planPrice.findMany({
      where: { planId: { in: ids } },
      select: { id: true, planId: true, version: true, interval: true, currency: true, amountMinor: true, listAmountMinor: true, isApproved: true, razorpayPlanId: true, requestedRazorpayPlanId: true, effectiveFrom: true, effectiveUntil: true },
      orderBy: [{ planId: "asc" }, { interval: "asc" }, { effectiveFrom: "desc" }, { version: "desc" }],
    }),
  ]);
  const entitlementByPlan = new Map(entitlements.map((item) => [item.planId, item]));
  const pricesByPlan = new Map<string, typeof prices>();
  const now = new Date();
  const chosenByKey = new Map<string, (typeof prices)[number]>();
  for (const price of prices) {
    const key = `${price.planId}:${price.interval}`;
    const isCurrentApproved = Boolean(
      price.isApproved &&
      price.effectiveFrom &&
      price.effectiveFrom <= now &&
      (!price.effectiveUntil || price.effectiveUntil > now),
    );
    const existing = chosenByKey.get(key);
    if (!existing) {
      chosenByKey.set(key, price);
    } else {
      const existingCurrent = Boolean(
        existing.isApproved &&
        existing.effectiveFrom &&
        existing.effectiveFrom <= now &&
        (!existing.effectiveUntil || existing.effectiveUntil > now),
      );
      if (isCurrentApproved && !existingCurrent) {
        chosenByKey.set(key, price);
      }
    }
  }
  for (const price of chosenByKey.values()) {
    const versions = pricesByPlan.get(price.planId) ?? [];
    pricesByPlan.set(price.planId, [...versions, price]);
  }
  return plans.map((plan) => {
    const commonFeatures = {
      featureVendorPortal: true,
      featureRfq: true,
      featureBidSubmission: true,
      featureNegotiations: true,
      featureBudget: true,
      featurePurchaseOrders: true,
      featureApprovalWorkflow: true,
      featureAdvancedAnalytics: true,
      featureEmailNotifications: true,
      featureReminders: true,
      featureAuditLogs: true,
      featureRbac: true,
      featureMfa: true,
    };
    const universalProcurement = PROCUREMENT_PLAN_DEFAULTS[plan.code];
    return {
      ...plan,
      ...(universalProcurement ? {
        supportTier: null,
        maxVendors: null,
        maxSuperAdmins: plan.code === "BASIC" ? 1 : plan.code === "BUSINESS" ? 2 : plan.maxSuperAdmins,
        maxEmployees: plan.code === "BASIC" ? 2 : plan.code === "BUSINESS" ? 5 : plan.maxEmployees,
        monthlyBidLimit: plan.code === "BASIC" ? 250 : plan.code === "BUSINESS" ? 500 : null,
        storageMb: null,
        ...commonFeatures,
        featureWhiteLabel: false,
      } : {}),
      subscribersCount: plan._count.organizations,
      targetAudience: "Buyer",
      procurement: universalProcurement ? {
        enabled: true,
        ...universalProcurement,
        catalogIndustries: [],
        allowVendorNameVisibility: entitlementByPlan.get(plan.id)?.allowVendorNameVisibility ?? false,
      } : entitlementByPlan.get(plan.id) ?? {
        enabled: false,
        tier: "TRIAL",
        monthlyRequestLimit: null,
        catalogIndustries: [],
        allowVendorNameVisibility: false,
        offerTiers: [],
      },
      procurementOfferTiers: universalProcurement?.offerTiers ?? entitlementByPlan.get(plan.id)?.offerTiers ?? [],
      prices: pricesByPlan.get(plan.id) ?? [],
    };
  });
}

async function savePlanProcurementSettings(
  tx: Prisma.TransactionClient,
  planId: string,
  code: string,
  settings: CreatePlanDtoType["procurement"] | UpdatePlanDtoType["procurement"],
) {
  const defaults = PROCUREMENT_PLAN_DEFAULTS[code];
  if (settings?.catalogIndustries?.length) {
    const activeCatalogs = await tx.iravyaIndustryCatalog.findMany({
      where: { name: { in: settings.catalogIndustries }, isActive: true },
      select: { name: true },
    });
    if (activeCatalogs.length !== settings.catalogIndustries.length) {
      throw new AppError("Procurement plan settings include an unknown or inactive industry catalog", 400);
    }
  }
  if (settings?.enabled === false && settings.allowVendorNameVisibility) {
    throw new AppError("Vendor-name visibility requires Iravya Procurement to be included in the plan", 400);
  }
  const existing = await tx.$queryRaw<Array<{ enabled: boolean; tier: string; monthlyRequestLimit: number | null; catalogIndustries: string[]; allowVendorNameVisibility: boolean; offerTiers: string[] }>>`
    SELECT enabled, tier::text AS tier, "monthlyRequestLimit", "catalogIndustries", "allowVendorNameVisibility", "offerTiers"
    FROM plan_procurement_entitlements WHERE "planId"=${planId} FOR UPDATE
  `;
  const values = {
    enabled: defaults ? true : settings?.enabled ?? existing[0]?.enabled ?? false,
    tier: settings?.tier ?? defaults?.tier ?? existing[0]?.tier ?? "TRIAL",
    monthlyRequestLimit: defaults ? null : settings?.monthlyRequestLimit !== undefined ? settings.monthlyRequestLimit : existing[0]?.monthlyRequestLimit ?? null,
    catalogIndustries: defaults ? [] : settings?.catalogIndustries ?? existing[0]?.catalogIndustries ?? [],
    allowVendorNameVisibility: settings?.allowVendorNameVisibility ?? existing[0]?.allowVendorNameVisibility ?? false,
    offerTiers: settings?.offerTiers ?? defaults?.offerTiers ?? existing[0]?.offerTiers ?? [],
  };
  await tx.$executeRaw`
    INSERT INTO plan_procurement_entitlements (id, "planId", enabled, tier, "monthlyRequestLimit", "catalogIndustries", "allowVendorNameVisibility", "offerTiers", "createdAt", "updatedAt")
    VALUES (${randomUUID()}, ${planId}, ${values.enabled}, ${values.tier}::"IravyaProcurementTier", ${values.monthlyRequestLimit}, ${values.catalogIndustries}::text[], ${values.allowVendorNameVisibility}, ${values.offerTiers}::text[], now(), now())
    ON CONFLICT ("planId") DO UPDATE SET enabled=EXCLUDED.enabled, tier=EXCLUDED.tier,
      "monthlyRequestLimit"=EXCLUDED."monthlyRequestLimit", "catalogIndustries"=EXCLUDED."catalogIndustries",
      "allowVendorNameVisibility"=EXCLUDED."allowVendorNameVisibility", "offerTiers"=EXCLUDED."offerTiers", "updatedAt"=now()
  `;
  return values;
}

async function resolveRazorpayPlanId(
  pricing: PlanPricingInputType | undefined,
  plan: { code: string; name: string },
): Promise<string | null> {
  if (!pricing || !pricing.connectToRazorpay || pricing.amountMinor === 0) return null;
  let config;
  try {
    config = readRazorpayConfig();
  } catch {
    throw new AppError("Razorpay configuration is invalid. Check the server billing mode and credentials.", 503);
  }
  if (!config.enabled) throw new AppError("Razorpay is not enabled. Configure the server billing mode and Razorpay credentials first.", 503);

  const provider = new RazorpayHttpProvider(config);
  const expectedPeriod = pricing.interval === "YEAR" ? "yearly" : "monthly";
  const expectedAmount = pricing.amountMinor;
  try {
    if (pricing.razorpayPlanId) {
      const existing = await provider.fetchPlan(pricing.razorpayPlanId);
      const item = existing.item && typeof existing.item === "object" ? existing.item as Record<string, unknown> : {};
      if (existing.id !== pricing.razorpayPlanId || item.amount !== expectedAmount || item.currency !== "INR" ||
          existing.period !== expectedPeriod || existing.interval !== 1) {
        throw new AppError("That Razorpay Plan ID must match this plan's amount, INR currency, and billing interval.", 400);
      }
      return pricing.razorpayPlanId;
    }
    const version = await prisma.planPrice.findFirst({
      where: { plan: { code: plan.code }, interval: pricing.interval },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const created = await provider.createPlan({
      name: plan.name.trim().slice(0, 100),
      amountMinor: expectedAmount,
      currency: "INR",
      period: expectedPeriod,
      interval: 1,
      idempotencyKey: `bidmi-plan-${plan.code}-${pricing.interval}-${(version?.version ?? 0) + 1}-${randomUUID()}`,
    });
    return created.id;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("Razorpay could not verify or create the plan. Check the Razorpay account and credentials, then try again.", 502);
  }
}

const OPERATOR_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

type PlatformAuditRow = Prisma.AuditLogGetPayload<{
  include: {
    performedBy: { select: { id: true; name: true; email: true } };
    organization: { select: { id: true; name: true } };
  };
}>;

function humanizeAuditAction(action: string): string {
  return action
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\./g, " · ")
    .trim();
}

function parseAuditBoundary(
  value: string | undefined,
  edge: "start" | "end",
): Date | undefined {
  if (!value?.trim()) return undefined;
  const raw = value.trim();
  // Calendar days from the UI are Asia/Kolkata (product timezone), not UTC.
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const iso =
      edge === "start"
        ? `${raw}T00:00:00.000+05:30`
        : `${raw}T23:59:59.999+05:30`;
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function mapPlatformAuditRow(row: PlatformAuditRow) {
  return {
    id: row.id,
    occurredAt: row.occurredAt.toISOString(),
    action: row.action,
    actionLabel: humanizeAuditAction(row.action),
    description: row.description,
    entityType: row.entityType,
    entityId: row.entityId,
    organizationId: row.organizationId,
    organization: row.organization
      ? {
          id: row.organization.id,
          name: row.organization.name,
        }
      : null,
    actor: row.performedBy
      ? {
          id: row.performedBy.id,
          name: row.performedBy.name,
          email: row.performedBy.email,
        }
      : null,
    ipAddress: row.ipAddress,
    userAgent: row.userAgent,
    changePayload: row.changePayload ?? null,
  };
}

class PlatformService {
  private readonly planPricing = new PlatformPlanPricingService();

  async listPlans() {
    const plans = await listPlansWithBillingAndProcurement();
    const catalog = await this.planPricing.list();
    const catalogByCode = new Map(catalog.plans.map((entry) => [entry.code, entry]));
    return plans.map((plan) => {
      const currentPrices = "prices" in plan && Array.isArray(plan.prices) ? plan.prices : [];
      const currentPriceIds = new Set(currentPrices.map((p) => p.id));
      const allVersions = catalogByCode.get(plan.code)?.proposals.flatMap((proposal) => proposal.versions) ?? [];
      const currentVersions = allVersions.filter((version) => currentPriceIds.has(version.id));
      return { ...plan, prices: currentVersions.length ? currentVersions : currentPrices };
    });
  }

  async createPlan(dto: CreatePlanDtoType, actor: JWTPayload, ip?: string) {
    const code = dto.code.toUpperCase();
    const exists = await prisma.plan.findUnique({ where: { code } });
    if (exists) throw new AppError("Plan code already exists", 409);
    if (dto.isDefault && dto.publicationStatus !== "PUBLIC") {
      throw new AppError("A default plan must be published", 400);
    }
    const razorpayPlanId = null;

    const plan = await prisma.$transaction(async (tx) => {
      if (dto.isDefault && dto.publicationStatus !== "PUBLIC") {
        throw new AppError("A default plan must be published", 400);
      }
      const created = await tx.plan.create({
        data: {
        code,
        name: dto.name.trim(),
        description: dto.description ?? null,
        supportTier: dto.supportTier ?? null,
        sortOrder: dto.sortOrder ?? 0,
        maxVendors: dto.maxVendors ?? null,
        maxSuperAdmins: dto.maxSuperAdmins ?? null,
        maxEmployees: dto.maxEmployees ?? null,
        storageMb: dto.storageMb ?? null,
        featureVendorPortal: dto.featureVendorPortal ?? true,
        featureRfq: dto.featureRfq ?? true,
        featureBidSubmission: dto.featureBidSubmission ?? true,
        featureNegotiations: dto.featureNegotiations ?? true,
        featureBudget: dto.featureBudget ?? true,
        featurePurchaseOrders: dto.featurePurchaseOrders ?? false,
        featureApprovalWorkflow: dto.featureApprovalWorkflow ?? true,
        featureAdvancedAnalytics: dto.featureAdvancedAnalytics ?? true,
        featureEmailNotifications: dto.featureEmailNotifications ?? true,
        featureReminders: dto.featureReminders ?? true,
        featureAuditLogs: dto.featureAuditLogs ?? true,
        featureRbac: dto.featureRbac ?? true,
        featureMfa: dto.featureMfa ?? true,
        featureWhiteLabel: false,
        publicationStatus: dto.publicationStatus,
        isDefault: dto.isDefault,
        trialDurationDays: dto.trialDurationDays ?? null,
        salesAssisted: dto.salesAssisted,
        isActive: dto.publicationStatus === "PUBLIC",
      },
      });
      const procurement = await savePlanProcurementSettings(tx, created.id, code, dto.procurement);
      return { ...created, procurement, procurementOfferTiers: procurement.offerTiers, prices: [] };
    });

    void AuditService.log({
      action: AUDIT.PLAN_CREATED,
      entityType: "Plan",
      entityId: plan.id,
      performedByUserId: actor.sub,
      organizationId: null,
      description: `Plan created: ${plan.code}`,
      changePayload: { code: plan.code, name: plan.name },
      ipAddress: ip,
    });

    if (dto.pricing) await this.planPricing.configureCatalogPrice({
      planCode: code, interval: dto.pricing.interval, amountMinor: dto.pricing.amountMinor,
      connectToRazorpay: dto.pricing.connectToRazorpay, razorpayPlanId: dto.pricing.razorpayPlanId,
    }, { userId: actor.sub, ipAddress: ip });
    return this.listPlans().then((all) => all.find((item) => item.code === code) ?? plan);
  }

  async updatePlan(
    code: string,
    dto: UpdatePlanDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    const normalizedCode = code.toUpperCase();
    const existing = await prisma.plan.findUnique({
      where: { code: normalizedCode },
    });
    if (!existing) throw new AppError("Plan not found", 404);
    if (existing.isInternal) throw new AppError("Internal system plans cannot be changed", 403);

    const { procurement: procurementSettings, pricing, ...planChanges } = dto;
    const razorpayPlanId = null;
    const plan = await prisma.$transaction(async (tx) => {
      const lockedPlan = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM plans WHERE id=${existing.id} FOR UPDATE`;
      if (!lockedPlan.length) throw new AppError("Plan not found", 404);
      const current = await tx.plan.findUnique({ where: { id: existing.id } });
      if (!current) throw new AppError("Plan not found", 404);
      const publicationStatus = planChanges.publicationStatus ?? current.publicationStatus;
      const isDefault = planChanges.isDefault ?? current.isDefault;
      if (isDefault && publicationStatus !== "PUBLIC") throw new AppError("A default plan must be published", 400);
      const updated = await tx.plan.update({
        where: { code: current.code },
        data: { ...planChanges, publicationStatus, isDefault, isActive: publicationStatus === "PUBLIC" },
      });
      const procurement = await savePlanProcurementSettings(tx, updated.id, normalizedCode, procurementSettings);
      return { ...updated, procurement, procurementOfferTiers: procurement.offerTiers };
    });

    void AuditService.log({
      action: AUDIT.PLAN_UPDATED,
      entityType: "Plan",
      entityId: plan.id,
      performedByUserId: actor.sub,
      organizationId: null,
      description: `Plan updated: ${plan.code}`,
      changePayload: { code: plan.code, changes: dto as Record<string, unknown> },
      ipAddress: ip,
    });

    if (pricing) await this.planPricing.configureCatalogPrice({
      planCode: normalizedCode, interval: pricing.interval, amountMinor: pricing.amountMinor,
      connectToRazorpay: pricing.connectToRazorpay, razorpayPlanId: pricing.razorpayPlanId,
    }, { userId: actor.sub, ipAddress: ip });
    return this.listPlans().then((all) => all.find((item) => item.code === normalizedCode) ?? plan);
  }

  async duplicatePlan(
    sourceCode: string,
    dto: DuplicatePlanDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    const normalizedSourceCode = sourceCode.toUpperCase();
    const targetCode = dto.newCode.toUpperCase();

    if (normalizedSourceCode === targetCode) {
      throw new AppError("New plan code must be different from source plan code", 400);
    }

    const source = await prisma.plan.findUnique({
      where: { code: normalizedSourceCode },
    });
    if (!source) throw new AppError("Source plan not found", 404);
    if (source.isInternal) throw new AppError("Internal system plans cannot be duplicated", 403);

    const exists = await prisma.plan.findUnique({ where: { code: targetCode } });
    if (exists) throw new AppError("Target plan code already exists", 409);

    const [sourceEntitlement] = await prisma.$queryRaw<Array<{
      enabled: boolean;
      tier: "TRIAL" | "SILVER" | "GOLD" | "PLATINUM" | "DIAMOND";
      monthlyRequestLimit: number | null;
      catalogIndustries: string[];
      allowVendorNameVisibility: boolean;
      offerTiers: string[];
    }>>`
      SELECT enabled, tier::text AS tier, "monthlyRequestLimit", "catalogIndustries", "allowVendorNameVisibility", "offerTiers"
      FROM plan_procurement_entitlements WHERE "planId" = ${source.id}
    `;

    const duplicated = await prisma.$transaction(async (tx) => {
      const created = await tx.plan.create({
        data: {
          code: targetCode,
          name: dto.newName.trim(),
          description: dto.description !== undefined ? dto.description : source.description,
          supportTier: source.supportTier,
          sortOrder: (source.sortOrder ?? 0) + 1,
          maxVendors: source.maxVendors,
          maxSuperAdmins: source.maxSuperAdmins,
          maxEmployees: source.maxEmployees,
          storageMb: source.storageMb,
          featureVendorPortal: source.featureVendorPortal,
          featureRfq: source.featureRfq,
          featureBidSubmission: source.featureBidSubmission,
          featureNegotiations: source.featureNegotiations,
          featureBudget: source.featureBudget,
          featurePurchaseOrders: source.featurePurchaseOrders,
          featureApprovalWorkflow: source.featureApprovalWorkflow,
          featureAdvancedAnalytics: source.featureAdvancedAnalytics,
          featureEmailNotifications: source.featureEmailNotifications,
          featureReminders: source.featureReminders,
          featureAuditLogs: source.featureAuditLogs,
          featureRbac: source.featureRbac,
          featureMfa: source.featureMfa,
          featureWhiteLabel: false,
          publicationStatus: "DRAFT",
          isDefault: false,
          trialDurationDays: source.trialDurationDays,
          salesAssisted: source.salesAssisted,
          isActive: false,
        },
      });

      const procurement = await savePlanProcurementSettings(tx, created.id, targetCode, sourceEntitlement ? {
        enabled: true,
        tier: "UNIVERSAL",
        monthlyRequestLimit: null,
        catalogIndustries: [],
        allowVendorNameVisibility: sourceEntitlement.allowVendorNameVisibility,
        offerTiers: sourceEntitlement.offerTiers as ("L1" | "L2" | "L3")[],
      } : undefined);

      return {
        ...created,
        subscribersCount: 0,
        targetAudience: "Buyer",
        procurement,
        procurementOfferTiers: procurement.offerTiers,
        prices: [],
      };
    });

    void AuditService.log({
      action: AUDIT.PLAN_CREATED,
      entityType: "Plan",
      entityId: duplicated.id,
      performedByUserId: actor.sub,
      organizationId: null,
      description: `Plan duplicated from ${source.code}: ${duplicated.code}`,
      changePayload: {
        sourceCode: source.code,
        code: duplicated.code,
        name: duplicated.name,
      },
      ipAddress: ip,
    });

    return duplicated;
  }

  async getDashboard() {
    const customerOrganizations = mergeActiveOrgWhere({ isIravyaVendorTenant: false });
    const [orgTotal, activeOrgs, suspendedOrgs, trialOrgs, userTotal, plans] =
      await Promise.all([
        // activeOrganizationWhere — dashboard excludes soft-deleted
        prisma.organization.count({ where: customerOrganizations }),
        prisma.organization.count({
          where: mergeActiveOrgWhere({ status: OrganizationStatus.ACTIVE, isIravyaVendorTenant: false }),
        }),
        prisma.organization.count({
          where: mergeActiveOrgWhere({ status: OrganizationStatus.SUSPENDED, isIravyaVendorTenant: false }),
        }),
        prisma.organization.count({
          where: mergeActiveOrgWhere({ status: OrganizationStatus.TRIAL, isIravyaVendorTenant: false }),
        }),
        prisma.user.count({
          where: { organizationId: { not: null }, organization: { isIravyaVendorTenant: false } },
        }),
        prisma.plan.findMany({ where: { isInternal: false }, orderBy: { code: "asc" } }),
      ]);

    const recentOrgs = await prisma.organization.findMany({
      where: customerOrganizations,
      take: 5,
      orderBy: { createdAt: "desc" },
      include: {
        plan: true,
        _count: { select: { users: true, vendors: true } },
      },
    });

    return {
      stats: {
        organizations: orgTotal,
        activeOrganizations: activeOrgs,
        suspendedOrganizations: suspendedOrgs,
        trialOrganizations: trialOrgs,
        totalUsers: userTotal,
        plans: plans.length,
      },
      recentOrganizations: recentOrgs.map((o) => ({
        id: o.id,
        name: o.name,
        status: o.status,
        deletedAt: o.deletedAt,
        plan: o.plan,
        users: o._count.users,
        vendors: o._count.vendors,
        createdAt: o.createdAt,
      })),
    };
  }

  async listOrganizations(
    query: ListOrganizationsQueryDtoType = {
      page: 1,
      limit: 20,
      includeDeleted: false,
    },
  ) {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 100);
    const skip = (page - 1) * limit;
    // activeOrganizationWhere unless includeDeletedOrganization list
    const baseWhere = query.includeDeleted
      ? { isIravyaVendorTenant: false }
      : mergeActiveOrgWhere({ isIravyaVendorTenant: false });
    const isUuidSearch = query.search
      ? /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(query.search)
      : false;
    const where = query.search
      ? {
          ...baseWhere,
          OR: [
            { name: { contains: query.search, mode: "insensitive" as const } },
            ...(isUuidSearch ? [{ id: query.search }] : []),
          ],
        }
      : baseWhere;

    const [orgs, total] = await Promise.all([
      prisma.organization.findMany({
        where,
        include: {
          plan: true,
          assignedPlanPrice: true,
          _count: {
            select: {
              vendors: true,
              users: true,
              rfqs: true,
              purchaseOrders: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.organization.count({ where }),
    ]);

    const orgIds = orgs.map((o) => o.id);
    const [employeeCounts, adminCounts, activeSubs] = await Promise.all([
      prisma.user.groupBy({
        by: ["organizationId"],
        where: {
          organizationId: { in: orgIds },
          role: UserRole.BUYER,
          isActive: true,
          buyerPermission: { not: BuyerPermission.PROCUREMENT_ADMIN },
        },
        _count: { _all: true },
      }),
      prisma.user.groupBy({
        by: ["organizationId"],
        where: {
          organizationId: { in: orgIds },
          role: UserRole.BUYER,
          isActive: true,
          buyerPermission: BuyerPermission.PROCUREMENT_ADMIN,
        },
        _count: { _all: true },
      }),
      prisma.organizationSubscription.findMany({
        where: {
          organizationId: { in: orgIds },
          status: { in: ["ACTIVE", "SCHEDULED_CANCELLATION", "TRIALING"] },
        },
        include: { planPrice: true },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const employeesByOrg = new Map(
      employeeCounts.map((row) => [row.organizationId!, row._count._all]),
    );
    const adminsByOrg = new Map(
      adminCounts.map((row) => [row.organizationId!, row._count._all]),
    );
    const activePriceByOrg = new Map<string, (typeof activeSubs)[number]["planPrice"]>();
    for (const sub of activeSubs) {
      if (sub.planPrice && !activePriceByOrg.has(sub.organizationId)) {
        activePriceByOrg.set(sub.organizationId, sub.planPrice);
      }
    }

    return {
      data: orgs.map((o) => ({
      id: o.id,
      name: o.name,
      status: o.status,
      deletedAt: o.deletedAt,
      deletionReason: o.deletionReason,
      billingEnforced: o.billingEnforced,
      platformAccessUntil: o.platformAccessUntil,
      storageUsedBytes: o.storageUsedBytes.toString(),
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
      plan: o.plan,
      assignedPlanPrice: o.assignedPlanPrice ?? activePriceByOrg.get(o.id) ?? null,
      usage: {
        vendors: o._count.vendors,
        employees: employeesByOrg.get(o.id) ?? 0,
        superAdmins: adminsByOrg.get(o.id) ?? 0,
        users: o._count.users,
        rfqs: o._count.rfqs,
        purchaseOrders: o._count.purchaseOrders,
        storageUsedMb: Number(o.storageUsedBytes / BYTES_PER_MB),
        storageUsedBytes: o.storageUsedBytes.toString(),
      },
    })),
      page,
      limit,
      total,
    };
  }

  async getOrganization(id: string) {
    // includeDeletedOrganization — platform SA may inspect soft-deleted orgs for restore
    const org = await prisma.organization.findFirst({
      where: { id, isIravyaVendorTenant: false },
      include: {
        plan: true,
        assignedPlanPrice: true,
        users: {
          where: {
            role: UserRole.BUYER,
            buyerPermission: BuyerPermission.PROCUREMENT_ADMIN,
          },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            isActive: true,
            buyerPermission: true,
            createdAt: true,
          },
        },
        _count: {
          select: {
            vendors: true,
            users: true,
            rfqs: true,
            purchaseOrders: true,
          },
        },
      },
    });
    if (!org) throw new AppError("Organization not found", 404);

    const [employees, superAdmins, currentBilling] = await Promise.all([
      prisma.user.count({
        where: {
          organizationId: id,
          role: UserRole.BUYER,
          isActive: true,
          buyerPermission: { not: BuyerPermission.PROCUREMENT_ADMIN },
        },
      }),
      prisma.user.count({
        where: {
          organizationId: id,
          role: UserRole.BUYER,
          isActive: true,
          buyerPermission: BuyerPermission.PROCUREMENT_ADMIN,
        },
      }),
      prisma.$queryRaw<Array<{
        status: string;
        planCode: string | null;
        planName: string | null;
        interval: string | null;
        amountMinor: number | null;
        currency: string | null;
        currentPeriodEnd: Date | null;
        trialEndsAt: Date | null;
        providerSubscriptionPresent: boolean;
      }>>`
        SELECT s."status"::text AS status,COALESCE(paid_plan.code,trial_plan.code) AS "planCode",
          COALESCE(paid_plan.name,trial_plan.name) AS "planName",pp.interval::text AS interval,
          CASE WHEN pp."isApproved" THEN pp."amountMinor" ELSE NULL END AS "amountMinor",
          CASE WHEN pp."isApproved" THEN pp.currency ELSE NULL END AS currency,
          s."currentPeriodEnd",s."trialEndsAt",(s."razorpaySubscriptionId" IS NOT NULL) AS "providerSubscriptionPresent"
        FROM organization_subscriptions s
        LEFT JOIN plan_prices pp ON pp.id=s."planPriceId"
        LEFT JOIN plans paid_plan ON paid_plan.id=pp."planId"
        LEFT JOIN trial_catalog_entries tc ON tc.id=s."trialCatalogEntryId"
        LEFT JOIN plans trial_plan ON trial_plan.id=tc."planId"
        WHERE s."organizationId"=${id} AND (
          s.status IN ('PENDING_AUTHORIZATION','ACTIVE','PAST_DUE','SCHEDULED_CANCELLATION') OR
          (s.status='TRIALING' AND s."trialEndsAt">CURRENT_TIMESTAMP)
        )
        ORDER BY CASE
          WHEN s.status IN ('ACTIVE','PAST_DUE','SCHEDULED_CANCELLATION') THEN 0
          WHEN s.status='TRIALING' THEN 1 ELSE 2 END,
          s."createdAt" DESC
        LIMIT 1
      `,
    ]);

    const subscription = currentBilling[0] ?? null;
    const platformAccessActive = Boolean(org.platformAccessUntil && org.platformAccessUntil > new Date());
    const billingState = subscription
      ? {
          type: subscription.planCode === org.plan.code ? "SUBSCRIPTION" : "PLAN_MISMATCH",
          status: subscription.status,
          planCode: subscription.planCode,
          planName: subscription.planName,
          interval: subscription.interval,
          amountMinor: subscription.amountMinor,
          currency: subscription.currency,
          currentPeriodEnd: subscription.currentPeriodEnd,
          trialEndsAt: subscription.trialEndsAt,
          providerSubscriptionPresent: subscription.providerSubscriptionPresent,
          planMatchesOrganization: subscription.planCode === org.plan.code,
        }
      : {
          type: platformAccessActive ? "PLATFORM_ACCESS" : org.platformAccessUntil ? "PLATFORM_ACCESS_EXPIRED" : "NO_ACTIVE_SUBSCRIPTION",
          status: platformAccessActive ? "PLATFORM_ACCESS" : org.platformAccessUntil ? "PLATFORM_ACCESS_EXPIRED" : "NO_ACTIVE_SUBSCRIPTION",
          planCode: org.plan.code,
          planName: org.plan.name,
          providerSubscriptionPresent: false,
          planMatchesOrganization: true,
          assignedPlanPrice: org.assignedPlanPrice,
          platformAccessUntil: org.platformAccessUntil,
          billingEnforced: org.billingEnforced,
        };

    return {
      ...org,
      storageUsedBytes: org.storageUsedBytes.toString(),
      billingState,
      usage: {
        vendors: org._count.vendors,
        employees,
        superAdmins,
        users: org._count.users,
        rfqs: org._count.rfqs,
        purchaseOrders: org._count.purchaseOrders,
        storageUsedMb: Number(org.storageUsedBytes / BYTES_PER_MB),
        storageUsedBytes: org.storageUsedBytes.toString(),
      },
    };
  }

  async createOrganization(
    dto: CreateOrganizationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    const plan = await prisma.plan.findUnique({ where: { code: dto.planCode } });
    if (!plan || !plan.isActive || plan.isInternal || plan.publicationStatus !== "PUBLIC") throw new AppError("Plan not found", 404);

    const passwordHash = await PasswordService.hash(dto.adminPassword);

    const org = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM plans WHERE id=${plan.id} FOR UPDATE`;
      const assignablePlan = await tx.plan.findUnique({ where: { id: plan.id } });
      if (!assignablePlan || !assignablePlan.isActive || assignablePlan.isInternal || assignablePlan.publicationStatus !== "PUBLIC") {
        throw new AppError("Select a published, active organization plan", 400);
      }
      const assignedPrice = dto.planPriceId
        ? await tx.planPrice.findUnique({ where: { id: dto.planPriceId } })
        : null;
      if (dto.planPriceId && (!assignedPrice || assignedPrice.planId !== assignablePlan.id)) {
        throw new AppError("The selected interval price does not belong to this plan", 400);
      }
      const platformAccessUntil = resolvePlatformAccessUntil({
        price: assignedPrice,
        requestedDate: dto.platformAccessUntil,
      });
      const created = await tx.organization.create({
        data: {
          name: dto.name,
          status: dto.status ?? OrganizationStatus.ACTIVE,
          planId: plan.id,
          assignedPlanPriceId: assignedPrice?.id ?? null,
          billingEnforced: true,
          platformAccessUntil,
          companyName: dto.name,
        },
      });

      await tx.user.create({
        data: {
          name: dto.adminName,
          email: dto.adminEmail,
          phone: dto.adminPhone ?? null,
          passwordHash,
          role: UserRole.BUYER,
          buyerPermission: BuyerPermission.PROCUREMENT_ADMIN,
          isActive: true,
          organizationId: created.id,
        },
      });

      const effectiveAt = new Date();
      await tx.auditLog.create({
        data: {
          action: AUDIT.ORG_CREATED,
          entityType: "Organization",
          entityId: created.id,
          performedByUserId: actor.sub,
          organizationId: created.id,
          description: `Organization created: ${created.name}`,
          changePayload: {
            name: created.name,
            adminEmail: dto.adminEmail,
          },
          ipAddress: ip ?? null,
        },
      });
      await tx.auditLog.create({
        data: {
          action: AUDIT.PLAN_ASSIGNED,
          entityType: "Organization",
          entityId: created.id,
          performedByUserId: actor.sub,
          organizationId: created.id,
          description: `Plan assigned at organization creation: ${dto.planCode}`,
          changePayload: {
            from: null,
            to: dto.planCode,
            planPriceId: assignedPrice?.id ?? null,
            interval: assignedPrice?.interval ?? null,
            amountMinor: assignedPrice?.amountMinor ?? null,
            razorpayPlanId: assignedPrice?.razorpayPlanId ?? null,
            billingEnforced: true,
            platformAccessUntil: platformAccessUntil?.toISOString() ?? null,
            assignmentType: "PLATFORM_ADMIN",
            reason: dto.planAssignmentReason,
            effectiveAt: effectiveAt.toISOString(),
          },
          ipAddress: ip ?? null,
        },
      });

      return created;
    });

    return this.getOrganization(org.id);
  }

  async preflightOrganizationPlanAssignment(
    id: string,
    dto: Pick<UpdateOrganizationDtoType, "planCode" | "planPriceId" | "platformAccessUntil" | "planAssignmentReason" | "forcePlanOverride">,
  ) {
    const current = await prisma.organization.findUnique({
      where: { id },
      include: { plan: true, assignedPlanPrice: true },
    });
    if (!current) throw new AppError("Organization not found", 404);
    if (current.deletedAt) throw new AppError("Organization is soft-deleted; restore it before updating", 400);
    const targetCode = dto.planCode ?? current.plan.code;
    const target = await prisma.plan.findUnique({ where: { code: targetCode } });
    if (!target || !target.isActive || target.isInternal || target.publicationStatus !== "PUBLIC") {
      throw new AppError("Select a published, active organization plan", 400);
    }
    const targetPriceId = dto.planPriceId === undefined
      ? (targetCode === current.plan.code ? current.assignedPlanPriceId : null)
      : dto.planPriceId;
    const price = targetPriceId
      ? await prisma.planPrice.findUnique({ where: { id: targetPriceId } })
      : null;
    if (targetPriceId && (!price || price.planId !== target.id)) {
      throw new AppError("The selected interval price does not belong to this plan", 400);
    }
    const planOrPriceChanged = targetCode !== current.plan.code || targetPriceId !== current.assignedPlanPriceId;
    const requestedAccessUntil = dto.platformAccessUntil === undefined
      ? current.platformAccessUntil
      : resolvePlatformAccessUntil({ price, requestedDate: dto.platformAccessUntil });
    const accessDateChanged = !sameInstant(current.platformAccessUntil, requestedAccessUntil);
    const changed = planOrPriceChanged || accessDateChanged || !current.billingEnforced;
    if (!changed) return { changed: false, hasActiveSubscription: false, hasActiveManualAccess: false };

    const now = new Date();
    const [activeSubscription, pendingProviderOperation] = await Promise.all([
      prisma.organizationSubscription.findFirst({
        where: {
          organizationId: id,
          OR: [
            { status: "PENDING_AUTHORIZATION" },
            {
              status: { in: ["ACTIVE", "PAST_DUE", "SCHEDULED_CANCELLATION"] },
              OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: now } }],
            },
            { status: "TRIALING", trialEndsAt: { gt: now } },
          ],
        },
        select: { id: true },
      }),
      prisma.billingProviderOperation.findFirst({
        where: {
          organizationId: id,
          product: "BIDMI_CORE",
          state: { in: ["PENDING", "SUBMITTED", "AMBIGUOUS", "RECONCILIATION_REQUIRED"] },
        },
        select: { id: true },
      }),
    ]);
    if (pendingProviderOperation) {
      throw new AppError("A billing provider operation is unresolved. Reconcile it before changing the organization plan.", 409);
    }
    const hasActiveManualAccess = Boolean(current.billingEnforced && current.platformAccessUntil && current.platformAccessUntil > now);
    const shortensManualAccess = hasActiveManualAccess && accessDateChanged &&
      (!requestedAccessUntil || requestedAccessUntil <= current.platformAccessUntil!);
    const replacingActiveEntitlement = planOrPriceChanged || accessDateChanged;
    if (replacingActiveEntitlement && activeSubscription && !dto.forcePlanOverride) {
      throw new AppError("This organization has an active subscription. Select administrative plan override to cancel it before changing the assigned plan.", 409);
    }
    if ((planOrPriceChanged || shortensManualAccess) && hasActiveManualAccess && !dto.forcePlanOverride) {
      throw new AppError(`This organization has platform-granted access through ${current.platformAccessUntil!.toISOString().slice(0, 10)}. Use administrative override to end or replace that grant.`, 409);
    }
    if (!dto.planAssignmentReason?.trim()) throw new AppError("A reason is required when assigning an organization plan", 400);
    return {
      changed: true,
      hasActiveSubscription: Boolean(activeSubscription && replacingActiveEntitlement),
      hasActiveManualAccess,
    };
  }

  async updateOrganization(
    id: string,
    dto: UpdateOrganizationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    const existing = await prisma.organization.findUnique({
      where: { id },
      include: { plan: true, assignedPlanPrice: true },
    });
    if (!existing) throw new AppError("Organization not found", 404);
    if (existing.deletedAt) {
      throw new AppError(
        "Organization is soft-deleted; restore it before updating",
        400,
      );
    }

    const wasSuspended = existing.status === OrganizationStatus.SUSPENDED;
    const willSuspend = dto.status === OrganizationStatus.SUSPENDED;

    const updated = await prisma.$transaction(async (tx) => {
      let planId = existing.planId;
      let assignedPlanPriceId = existing.assignedPlanPriceId;
      let platformAccessUntil = existing.platformAccessUntil;
      let billingEnforced = existing.billingEnforced;
      let planAssignment: { from: string; to: string; fromPriceId: string | null; toPriceId: string | null; interval: string | null; amountMinor: number | null; fromPlatformAccessUntil: string | null; platformAccessUntil: string | null; fromBillingEnforced: boolean; billingEnforced: boolean } | null = null;
      const assignmentRequested = dto.planCode !== undefined || dto.planPriceId !== undefined || dto.platformAccessUntil !== undefined;
      if (assignmentRequested) {
        await tx.$queryRaw`SELECT id FROM organizations WHERE id=${id} FOR UPDATE`;
        const current = await tx.organization.findUnique({ where: { id }, include: { plan: true, assignedPlanPrice: true } });
        if (!current) throw new AppError("Organization not found", 404);
        if (current.deletedAt) throw new AppError("Organization is soft-deleted; restore it before updating", 400);
        const targetCode = dto.planCode ?? current.plan.code;
        const targetPriceId = dto.planPriceId === undefined
          ? (targetCode === current.plan.code ? current.assignedPlanPriceId : null)
          : dto.planPriceId;
        const initialTarget = await tx.plan.findUnique({ where: { code: targetCode } });
        if (!initialTarget) throw new AppError("Select a published, active organization plan", 400);
        await tx.$queryRaw`SELECT id FROM plans WHERE id=${initialTarget.id} FOR UPDATE`;
        const target = await tx.plan.findUnique({ where: { id: initialTarget.id } });
        if (!target || !target.isActive || target.isInternal || target.publicationStatus !== "PUBLIC") {
          throw new AppError("Select a published, active organization plan", 400);
        }
        const assignedPrice = targetPriceId
          ? await tx.planPrice.findUnique({ where: { id: targetPriceId } })
          : null;
        if (targetPriceId && (!assignedPrice || assignedPrice.planId !== target.id)) {
          throw new AppError("The selected interval price does not belong to this plan", 400);
        }
        const planOrPriceChanged = targetCode !== current.plan.code || targetPriceId !== current.assignedPlanPriceId;
        const nextPlatformAccessUntil = dto.platformAccessUntil !== undefined
          ? resolvePlatformAccessUntil({ price: assignedPrice, requestedDate: dto.platformAccessUntil })
          : planOrPriceChanged
            ? resolvePlatformAccessUntil({ price: assignedPrice })
            : current.platformAccessUntil ?? resolvePlatformAccessUntil({ price: assignedPrice });
        const accessDateChanged = !sameInstant(current.platformAccessUntil, nextPlatformAccessUntil);
        const billingEnforcementChanged = !current.billingEnforced;
        const assignmentChanged = planOrPriceChanged || accessDateChanged || billingEnforcementChanged;
        if (assignmentChanged) {
          const now = new Date();
          const activeSubscription = await tx.organizationSubscription.findFirst({
            where: {
              organizationId: id,
              OR: [
                { status: "PENDING_AUTHORIZATION" },
                {
                  status: { in: ["ACTIVE", "PAST_DUE", "SCHEDULED_CANCELLATION"] },
                  OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: now } }],
                },
                { status: "TRIALING", trialEndsAt: { gt: now } },
              ],
            },
            select: { id: true },
          });
          const pendingProviderOperation = await tx.billingProviderOperation.findFirst({
            where: {
              organizationId: id,
              product: "BIDMI_CORE",
              state: { in: ["PENDING", "SUBMITTED", "AMBIGUOUS", "RECONCILIATION_REQUIRED"] },
            },
            select: { id: true },
          });
          if (planOrPriceChanged || accessDateChanged) {
            assertDirectPlanAssignment(target, {
              activeSubscription: Boolean(activeSubscription),
              pendingProviderOperation: Boolean(pendingProviderOperation),
            });
            const hasActiveManualAccess = Boolean(current.billingEnforced && current.platformAccessUntil && current.platformAccessUntil > new Date());
            const shortensManualAccess = hasActiveManualAccess && accessDateChanged &&
              (!nextPlatformAccessUntil || nextPlatformAccessUntil <= current.platformAccessUntil!);
            if ((planOrPriceChanged || shortensManualAccess) && hasActiveManualAccess && !dto.forcePlanOverride) {
              throw new AppError("This organization has an active platform access grant. Use administrative override to end or replace it.", 409);
            }
          }
          if (!dto.planAssignmentReason?.trim()) throw new AppError("A reason is required when assigning an organization plan", 400);
          planId = target.id;
          assignedPlanPriceId = assignedPrice?.id ?? null;
          platformAccessUntil = nextPlatformAccessUntil;
          billingEnforced = true;
          planAssignment = {
            from: current.plan.code,
            to: target.code,
            fromPriceId: current.assignedPlanPriceId,
            toPriceId: assignedPrice?.id ?? null,
            interval: assignedPrice?.interval ?? null,
            amountMinor: assignedPrice?.amountMinor ?? null,
            fromPlatformAccessUntil: current.platformAccessUntil?.toISOString() ?? null,
            platformAccessUntil: nextPlatformAccessUntil?.toISOString() ?? null,
            fromBillingEnforced: current.billingEnforced,
            billingEnforced: true,
          };
        }
      }
      const namePatch =
        dto.name !== undefined
          ? {
              name: dto.name,
              // Keep PO / portal company label aligned when renaming the org.
              ...(existing.companyName === existing.name || !existing.companyName
                ? { companyName: dto.name }
                : {}),
            }
          : {};
      const org = await tx.organization.update({
        where: { id },
        data: {
          ...namePatch,
          ...(dto.status !== undefined && { status: dto.status }),
          ...(assignmentRequested && { planId, assignedPlanPriceId, platformAccessUntil, billingEnforced }),
        },
      });

      if (willSuspend && !wasSuspended) {
        await tx.user.updateMany({
          where: { organizationId: id },
          data: { tokenVersion: { increment: 1 } },
        });
        await tx.userSession.deleteMany({
          where: { user: { organizationId: id } },
        });
      }

      if (planAssignment) {
        const effectiveAt = new Date();
        await tx.auditLog.create({
          data: {
            action: AUDIT.PLAN_ASSIGNED,
            entityType: "Organization",
            entityId: id,
            performedByUserId: actor.sub,
            organizationId: id,
            description: `Plan/access assignment updated: ${planAssignment.from} → ${planAssignment.to}`,
            changePayload: {
              ...planAssignment,
              assignmentType: dto.forcePlanOverride ? "PLATFORM_ADMIN_OVERRIDE" : "PLATFORM_ADMIN",
              reason: dto.planAssignmentReason,
              effectiveAt: effectiveAt.toISOString(),
            },
            ipAddress: ip ?? null,
          },
        });
      }

      return org;
    });

    if (willSuspend && !wasSuspended) {
      const { invalidateTokenVersionCache } = await import(
        "@/lib/auth-token.mts"
      );
      invalidateTokenVersionCache();

      void AuditService.log({
        action: AUDIT.ORG_SUSPENDED,
        entityType: "Organization",
        entityId: id,
        performedByUserId: actor.sub,
        organizationId: id,
        description: `Organization suspended: ${updated.name}`,
        ipAddress: ip,
      });
    } else if (
      dto.status === OrganizationStatus.ACTIVE &&
      wasSuspended
    ) {
      void AuditService.log({
        action: AUDIT.ORG_ACTIVATED,
        entityType: "Organization",
        entityId: id,
        performedByUserId: actor.sub,
        organizationId: id,
        description: `Organization activated: ${updated.name}`,
        ipAddress: ip,
      });
    } else {
      void AuditService.log({
        action: AUDIT.ORG_UPDATED,
        entityType: "Organization",
        entityId: id,
        performedByUserId: actor.sub,
        organizationId: id,
        description: `Organization updated: ${updated.name}`,
        changePayload: dto as Record<string, unknown>,
        ipAddress: ip,
      });
    }

    return this.getOrganization(updated.id);
  }

  async suspendOrganization(id: string, actor: JWTPayload, ip?: string) {
    return this.updateOrganization(
      id,
      { status: OrganizationStatus.SUSPENDED },
      actor,
      ip,
    );
  }

  async activateOrganization(id: string, actor: JWTPayload, ip?: string) {
    const existing = await prisma.organization.findUnique({ where: { id } });
    if (!existing) throw new AppError("Organization not found", 404);
    if (existing.deletedAt) {
      throw new AppError(
        "Restore the organization before activating it",
        400,
      );
    }
    return this.updateOrganization(
      id,
      { status: OrganizationStatus.ACTIVE },
      actor,
      ip,
    );
  }

  /**
   * Soft-delete: sets deletedAt + SUSPENDED. Replaces deletionReason (does not
   * append). Prior billing-suspension context remains in AuditLog only.
   * Does not touch EntityCounter — coded RFQ/QUO/PO rows remain, so counters
   * must stay so restore + activate does not reuse sequence numbers.
   */
  async softDeleteOrganization(
    id: string,
    dto: SoftDeleteOrganizationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    const existing = await prisma.organization.findUnique({ where: { id } });
    if (!existing) throw new AppError("Organization not found", 404);
    if (existing.deletedAt) {
      throw new AppError("Organization is already soft-deleted", 400);
    }

    const reason =
      dto.reason?.trim() || "Soft-deleted by platform";

    await prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id },
        data: {
          deletedAt: new Date(),
          deletionReason: reason,
          status: OrganizationStatus.SUSPENDED,
        },
      });
      // Parity with suspend: revoke live sessions immediately.
      await tx.user.updateMany({
        where: { organizationId: id },
        data: { tokenVersion: { increment: 1 } },
      });
      await tx.userSession.deleteMany({
        where: { user: { organizationId: id } },
      });
    });

    // Clears the whole process cache (incl. platform SA). Soft-delete is rare;
    // next auth call reloads tokenVersion — not scoped to this org on purpose.
    const { invalidateTokenVersionCache } = await import(
      "@/lib/auth-token.mts"
    );
    invalidateTokenVersionCache();

    void AuditService.log({
      action: AUDIT.ORG_SOFT_DELETED,
      entityType: "Organization",
      entityId: id,
      performedByUserId: actor.sub,
      organizationId: id,
      description: `Organization soft-deleted: ${existing.name} (${reason})`,
      ipAddress: ip,
    });

    return this.getOrganization(id);
  }

  /**
   * Clears deletedAt and deletionReason; leaves status SUSPENDED.
   * Call activateOrganization for ACTIVE.
   */
  async restoreOrganization(id: string, actor: JWTPayload, ip?: string) {
    const existing = await prisma.organization.findUnique({ where: { id } });
    if (!existing) throw new AppError("Organization not found", 404);
    if (!existing.deletedAt) {
      throw new AppError("Organization is not soft-deleted", 400);
    }

    await prisma.organization.update({
      where: { id },
      data: {
        deletedAt: null,
        deletionReason: null,
        status: OrganizationStatus.SUSPENDED,
      },
    });

    void AuditService.log({
      action: AUDIT.ORG_RESTORED,
      entityType: "Organization",
      entityId: id,
      performedByUserId: actor.sub,
      organizationId: id,
      description: `Organization restored (still suspended): ${existing.name}`,
      ipAddress: ip,
    });

    return this.getOrganization(id);
  }

  async assignPlan(
    id: string,
    planCode: string,
    planPriceId: string | null | undefined,
    platformAccessUntil: string | null | undefined,
    planAssignmentReason: string,
    forcePlanOverride: boolean | undefined,
    actor: JWTPayload,
    ip?: string,
  ) {
    return this.updateOrganization(id, { planCode, planPriceId, platformAccessUntil, planAssignmentReason, forcePlanOverride }, actor, ip);
  }

  async listOperators() {
    return prisma.user.findMany({
      where: {
        role: UserRole.PLATFORM_SUPER_ADMIN,
        organizationId: null,
      },
      select: OPERATOR_SELECT,
      orderBy: { createdAt: "asc" },
    });
  }

  async createOperator(
    dto: CreatePlatformOperatorDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    const exists = await prisma.user.findFirst({
      where: {
        email: dto.email,
        role: UserRole.PLATFORM_SUPER_ADMIN,
        organizationId: null,
      },
    });
    if (exists) throw new AppError("Email already in use", 409);

    const passwordHash = await PasswordService.hash(dto.password);
    // mfaEnabled stays false; platformLogin requires authenticator setup
    // before a session is issued. Do not skip that enrollment path.
    const operator = await prisma.user.create({
      data: {
        name: dto.name,
        email: dto.email,
        phone: dto.phone ?? null,
        passwordHash,
        role: UserRole.PLATFORM_SUPER_ADMIN,
        isActive: true,
        organizationId: null,
      },
      select: OPERATOR_SELECT,
    });

    void AuditService.log({
      action: AUDIT.PLATFORM_OPERATOR_CREATED,
      entityType: "User",
      entityId: operator.id,
      performedByUserId: actor.sub,
      organizationId: null,
      description: `Platform operator created: ${operator.email}`,
      ipAddress: ip,
    });

    return operator;
  }

  async updateOperator(
    id: string,
    dto: UpdatePlatformOperatorDtoType,
    actor: JWTPayload,
  ) {
    const existing = await prisma.user.findFirst({
      where: {
        id,
        role: UserRole.PLATFORM_SUPER_ADMIN,
        organizationId: null,
      },
    });
    if (!existing) throw new AppError("Platform admin not found", 404);

    if (existing.id === actor.sub && dto.isActive === false) {
      throw new AppError("Cannot deactivate your own account", 400);
    }

    const passwordHash = dto.password
      ? await PasswordService.hash(dto.password)
      : undefined;

    const shouldRevoke =
      dto.isActive === false || Boolean(passwordHash);

    const updated = await prisma.user.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.phone !== undefined && { phone: dto.phone }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        ...(passwordHash && { passwordHash }),
        ...(shouldRevoke ? { tokenVersion: { increment: 1 } } : {}),
      },
      select: OPERATOR_SELECT,
    });

    if (shouldRevoke) {
      await prisma.userSession.deleteMany({ where: { userId: id } });
      const { invalidateTokenVersionCache } = await import(
        "@/lib/auth-token.mts"
      );
      invalidateTokenVersionCache(id);
    }

    return updated;
  }

  async toggleOperator(id: string, actor: JWTPayload) {
    const existing = await prisma.user.findFirst({
      where: {
        id,
        role: UserRole.PLATFORM_SUPER_ADMIN,
        organizationId: null,
      },
    });
    if (!existing) throw new AppError("Platform admin not found", 404);
    if (existing.id === actor.sub) {
      throw new AppError("Cannot deactivate your own account", 400);
    }
    return this.updateOperator(id, { isActive: !existing.isActive }, actor);
  }

  async listAuditLogs(query: PlatformAuditQueryDtoType) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const platformScope: Prisma.AuditLogWhereInput = {
      OR: [
        { organizationId: null },
        { entityType: { in: ["Plan", "Organization"] } },
      ],
    };

    const fromDate = parseAuditBoundary(query.fromDate, "start");
    const toDate = parseAuditBoundary(query.toDate, "end");

    const where: Prisma.AuditLogWhereInput = {
      AND: [
        platformScope,
        query.organizationId
          ? { organizationId: query.organizationId }
          : undefined,
        search
          ? {
              OR: [
                { description: { contains: search, mode: "insensitive" } },
                { entityType: { contains: search, mode: "insensitive" } },
                { entityId: { contains: search, mode: "insensitive" } },
                { action: { contains: search, mode: "insensitive" } },
                { ipAddress: { contains: search, mode: "insensitive" } },
                {
                  performedBy: {
                    is: {
                      OR: [
                        { name: { contains: search, mode: "insensitive" } },
                        { email: { contains: search, mode: "insensitive" } },
                      ],
                    },
                  },
                },
                {
                  organization: {
                    is: {
                      OR: [
                        { name: { contains: search, mode: "insensitive" } },
                      ],
                    },
                  },
                },
              ],
            }
          : undefined,
        query.action
          ? { action: { contains: query.action, mode: "insensitive" } }
          : undefined,
        query.entityType
          ? { entityType: { contains: query.entityType, mode: "insensitive" } }
          : undefined,
        fromDate ? { occurredAt: { gte: fromDate } } : undefined,
        toDate ? { occurredAt: { lte: toDate } } : undefined,
      ].filter(Boolean) as Prisma.AuditLogWhereInput[],
    };

    const [total, rows] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: { occurredAt: "desc" },
        skip,
        take: limit,
        include: {
          performedBy: {
            select: { id: true, name: true, email: true },
          },
          organization: {
            select: { id: true, name: true },
          },
        },
      }),
    ]);

    return {
      data: rows.map(mapPlatformAuditRow),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async getAuditLog(id: string) {
    const row = await prisma.auditLog.findFirst({
      where: {
        id,
        OR: [
          { organizationId: null },
          { entityType: { in: ["Plan", "Organization"] } },
        ],
      },
      include: {
        performedBy: {
          select: { id: true, name: true, email: true },
        },
        organization: {
          select: { id: true, name: true },
        },
      },
    });
    if (!row) throw new AppError("Audit log not found", 404);
    return mapPlatformAuditRow(row);
  }

  async updateOrganizationEntitlementPolicy(
    id: string,
    data: {
      entitlementPolicyVersion?: "LEGACY_V1" | "WEBSITE_ALIGNED_V2";
      customMaxEmployees?: number | null;
      customEmployeesUnlimited?: boolean;
      customMaxSuperAdmins?: number | null;
      customSuperAdminsUnlimited?: boolean;
      customStorageMb?: number | null;
      customStorageUnlimited?: boolean;
      reason?: string;
    },
    actor: JWTPayload,
    ip?: string,
  ) {
    const existing = await prisma.organization.findFirst({
      where: mergeActiveOrgWhere({ id }),
      select: {
        id: true,
        entitlementPolicyVersion: true,
        customMaxEmployees: true,
        customEmployeesUnlimited: true,
        customMaxSuperAdmins: true,
        customSuperAdminsUnlimited: true,
        customStorageMb: true,
        customStorageUnlimited: true,
      },
    });
    if (!existing) throw new AppError("Organization not found", 404);

    const updated = await prisma.organization.update({
      where: { id },
      data: {
        ...(data.entitlementPolicyVersion !== undefined ? { entitlementPolicyVersion: data.entitlementPolicyVersion } : {}),
        ...(data.customMaxEmployees !== undefined ? { customMaxEmployees: data.customMaxEmployees } : {}),
        ...(data.customEmployeesUnlimited !== undefined ? { customEmployeesUnlimited: data.customEmployeesUnlimited } : {}),
        ...(data.customMaxSuperAdmins !== undefined ? { customMaxSuperAdmins: data.customMaxSuperAdmins } : {}),
        ...(data.customSuperAdminsUnlimited !== undefined ? { customSuperAdminsUnlimited: data.customSuperAdminsUnlimited } : {}),
        ...(data.customStorageMb !== undefined ? { customStorageMb: data.customStorageMb } : {}),
        ...(data.customStorageUnlimited !== undefined ? { customStorageUnlimited: data.customStorageUnlimited } : {}),
      },
      select: {
        id: true,
        entitlementPolicyVersion: true,
        customMaxEmployees: true,
        customEmployeesUnlimited: true,
        customMaxSuperAdmins: true,
        customSuperAdminsUnlimited: true,
        customStorageMb: true,
        customStorageUnlimited: true,
      },
    });

    await prisma.auditLog.create({
      data: {
        organizationId: id,
        performedById: actor.sub,
        action: "ORGANIZATION_ENTITLEMENT_POLICY_UPDATED",
        entityType: "Organization",
        entityId: id,
        ipAddress: ip ?? null,
        metadata: {
          reason: data.reason ?? null,
          previous: existing,
          next: updated,
        },
      },
    });

    return updated;
  }
}

export default new PlatformService();
