/**
 * Organization settings facade (formerly PlatformConfig singleton).
 * All config fields live on Organization; this repository is the access layer.
 */
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { Prisma } from "@prisma/client";
import {
  DEPARTMENTS,
  RFQ_CATEGORIES,
} from "@/constants/rfq-options.mts";
import {
  flattenCategories,
  parseDepartmentCategoryMap,
  resolveDepartmentCategories,
  type DepartmentCategoryMap,
} from "@/modules/shared/lib/rfq-lists.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { mergeActiveOrgWhere } from "@/lib/orgGuard.mts";

function withFallback(values: string[] | null | undefined, fallback: readonly string[]) {
  return values?.length ? values : [...fallback];
}

function resolveOrgId(organizationId?: string | null): string {
  const id = organizationId ?? getRequestOrganizationId();
  if (!id) throw new AppError("Organization context required", 403);
  return id;
}

const CONFIG_SELECT = {
  companyName: true,
  companyAddress: true,
  companyCity: true,
  companyState: true,
  companyPincode: true,
  companyPhone: true,
  companyGstNumber: true,
  companyContactName: true,
  companyLogoUrl: true,
  poLetterheadUrl: true,
  poFooterImageUrl: true,
  poRequireApproval: true,
  poApprovalThreshold: true,
  allowAdminSelfApproval: true,
  poDefaultTerms: true,
  rfqCodePrefix: true,
  poCodePrefix: true,
  vendorCodePrefix: true,
  quotationCodePrefix: true,
  defaultNegotiationMaxRounds: true,
} as const;

export const platformConfigRepository = {
  async ensureRow() {
    // activeOrganizationWhere — bootstrap warning counts live orgs only
    const count = await prisma.organization.count({
      where: mergeActiveOrgWhere({}),
    });
    if (count === 0) {
      console.error(
        "[bootstrap] NO ORGANIZATIONS provisioned. The API is listening, but tenant logins will fail until a platform operator creates an organization.",
      );
    }
  },

  async get(organizationId?: string | null) {
    const id = resolveOrgId(organizationId);
    // activeOrganizationWhere
    return prisma.organization.findFirst({
      where: mergeActiveOrgWhere({ id }),
      select: CONFIG_SELECT,
    });
  },

  async getMfaPolicy(organizationId?: string | null) {
    const id = resolveOrgId(organizationId);
    // activeOrganizationWhere
    const row = await prisma.organization.findFirst({
      where: mergeActiveOrgWhere({ id }),
      select: {
        requireMfaBuyers: true,
        requireMfaVendors: true,
      },
    });
    return {
      requireMfaBuyers: row?.requireMfaBuyers ?? false,
      requireMfaVendors: row?.requireMfaVendors ?? false,
    };
  },

  async updateMfaPolicy(
    data: {
      requireMfaBuyers: boolean;
      requireMfaVendors: boolean;
    },
    organizationId?: string | null,
  ) {
    const id = resolveOrgId(organizationId);
    return prisma.organization.update({
      where: { id },
      data,
      select: {
        requireMfaBuyers: true,
        requireMfaVendors: true,
      },
    });
  },

  async getRfqLists(organizationId?: string | null) {
    const id = resolveOrgId(organizationId);
    // activeOrganizationWhere
    const row = await prisma.organization.findFirst({
      where: mergeActiveOrgWhere({ id }),
      select: {
        rfqCategories: true,
        departments: true,
        departmentCategories: true,
      },
    });
    const departments = withFallback(row?.departments, DEPARTMENTS);
    const departmentCategories = resolveDepartmentCategories(
      departments,
      parseDepartmentCategoryMap(row?.departmentCategories),
    );
    const rfqCategories = flattenCategories(departmentCategories);
    return {
      rfqCategories: rfqCategories.length
        ? rfqCategories
        : withFallback(row?.rfqCategories, RFQ_CATEGORIES),
      departments,
      departmentCategories,
    };
  },

  async updateRfqLists(
    data: {
      rfqCategories: string[];
      departments: string[];
      departmentCategories: DepartmentCategoryMap;
    },
    organizationId?: string | null,
  ) {
    const id = resolveOrgId(organizationId);
    return prisma.organization.update({
      where: { id },
      data,
      select: {
        rfqCategories: true,
        departments: true,
        departmentCategories: true,
      },
    });
  },

  async getPoBranding(organizationId?: string | null) {
    const sel = {
      name: true,
      slug: true,
      companyName: true,
      companyType: true,
      companyWebsite: true,
      companyAddress: true,
      companyCity: true,
      companyState: true,
      companyPincode: true,
      companyPhone: true,
      companyGstNumber: true,
      companyContactName: true,
      billingEmail: true,
      companyLogoUrl: true,
      poLetterheadUrl: true,
      poFooterImageUrl: true,
      poRequireApproval: true,
      poApprovalThreshold: true,
      allowAdminSelfApproval: true,
      poDefaultTerms: true,
    } as const;
    const id = resolveOrgId(organizationId);
    // activeOrganizationWhere
    const row = await prisma.organization.findFirst({
      where: mergeActiveOrgWhere({ id }),
      select: sel,
    });
    return {
      companyName:
        row?.companyName &&
        row.slug &&
        row.companyName.trim().toLowerCase() === row.slug.trim().toLowerCase()
          ? row.name ?? row.companyName
          : (row?.companyName ?? row?.name ?? "My Company"),
      companyWebsite: row?.companyWebsite ?? null,
      companyType: row?.companyType ?? null,
      companyAddress: row?.companyAddress ?? null,
      companyCity: row?.companyCity ?? null,
      companyState: row?.companyState ?? null,
      companyPincode: row?.companyPincode ?? null,
      companyPhone: row?.companyPhone ?? null,
      companyGstNumber: row?.companyGstNumber ?? null,
      companyContactName: row?.companyContactName ?? null,
      billingEmail: row?.billingEmail ?? null,
      companyLogoUrl: row?.companyLogoUrl ?? null,
      poLetterheadUrl: row?.poLetterheadUrl ?? null,
      poFooterImageUrl: row?.poFooterImageUrl ?? null,
      poRequireApproval: row?.poRequireApproval ?? true,
      poApprovalThreshold: Number(row?.poApprovalThreshold ?? 0),
      allowAdminSelfApproval: row?.allowAdminSelfApproval ?? false,
      poDefaultTerms: row?.poDefaultTerms ?? null,
    };
  },

  async updatePoBranding(
    data: Record<string, unknown>,
    organizationId?: string | null,
  ) {
    const sel = {
      companyName: true,
      companyType: true,
      companyWebsite: true,
      companyAddress: true,
      companyCity: true,
      companyState: true,
      companyPincode: true,
      companyPhone: true,
      companyGstNumber: true,
      companyContactName: true,
      billingEmail: true,
      companyLogoUrl: true,
      poLetterheadUrl: true,
      poFooterImageUrl: true,
      poRequireApproval: true,
      poApprovalThreshold: true,
      allowAdminSelfApproval: true,
      poDefaultTerms: true,
    } as const;
    const id = resolveOrgId(organizationId);
    return prisma.organization.update({
      where: { id },
      data,
      select: sel,
    });
  },

  async updateAdminSelfApprovalPolicy(input: {
    organizationId: string;
    actorUserId: string;
    allowAdminSelfApproval: boolean;
    ipAddress?: string;
  }) {
    return prisma.$transaction(async (tx) => {
      const [current] = await tx.$queryRaw<Array<{ allowAdminSelfApproval: boolean }>>`
        SELECT "allowAdminSelfApproval"
        FROM "organizations"
        WHERE "id" = ${input.organizationId} AND "deletedAt" IS NULL
        FOR UPDATE
      `;
      if (!current) throw new AppError("Organization not found", 404);

      const previousValue = current.allowAdminSelfApproval;
      const updated = await tx.organization.update({
        where: { id: input.organizationId },
        data: { allowAdminSelfApproval: input.allowAdminSelfApproval },
        select: { allowAdminSelfApproval: true },
      });

      if (previousValue !== updated.allowAdminSelfApproval) {
        await tx.auditLog.create({
          data: {
            organizationId: input.organizationId,
            performedByUserId: input.actorUserId,
            entityType: "Organization",
            entityId: input.organizationId,
            action: "Organization.PoSelfApprovalPolicyChanged",
            description: input.allowAdminSelfApproval
              ? "Purchase Order administrator self-approval enabled"
              : "Purchase Order administrator self-approval disabled",
            changePayload: {
              allowAdminSelfApproval: {
                previousValue,
                newValue: updated.allowAdminSelfApproval,
              },
            } as Prisma.InputJsonValue,
            ipAddress: input.ipAddress,
          },
        });
      }
      return updated;
    });
  },
};
