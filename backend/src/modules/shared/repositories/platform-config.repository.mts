import { prisma } from "@/lib/prisma.mts";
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

function withFallback(values: string[] | null | undefined, fallback: readonly string[]) {
  return values?.length ? values : [...fallback];
}

export const platformConfigRepository = {
  async ensureRow() {
    await prisma.platformConfig.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1 },
    });
  },

  async get() {
    return prisma.platformConfig.findUnique({
      where: { id: 1 },
      select: {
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
        poDefaultTerms: true,
        rfqCodePrefix: true,
        poCodePrefix: true,
        vendorCodePrefix: true,
        quotationCodePrefix: true,
        defaultNegotiationMaxRounds: true,
      },
    });
  },

  async getMfaPolicy() {
    const row = await prisma.platformConfig.findUnique({
      where: { id: 1 },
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

  async updateMfaPolicy(data: {
    requireMfaBuyers: boolean;
    requireMfaVendors: boolean;
  }) {
    return prisma.platformConfig.upsert({
      where: { id: 1 },
      update: data,
      create: {
        id: 1,
        ...data,
      },
      select: {
        requireMfaBuyers: true,
        requireMfaVendors: true,
      },
    });
  },

  async getRfqLists() {
    const row = await prisma.platformConfig.findUnique({
      where: { id: 1 },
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

  async updateRfqLists(data: {
    rfqCategories: string[];
    departments: string[];
    departmentCategories: DepartmentCategoryMap;
  }) {
    return prisma.platformConfig.upsert({
      where: { id: 1 },
      update: data,
      create: {
        id: 1,
        ...data,
      },
      select: {
        rfqCategories: true,
        departments: true,
        departmentCategories: true,
      },
    });
  },

  async getPoBranding() {
    const sel = {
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
      poDefaultTerms: true,
    } as const;
    const row = await prisma.platformConfig.findUnique({
      where: { id: 1 },
      select: sel,
    });
    return {
      companyName: row?.companyName ?? "My Company",
      companyAddress: row?.companyAddress ?? null,
      companyCity: row?.companyCity ?? null,
      companyState: row?.companyState ?? null,
      companyPincode: row?.companyPincode ?? null,
      companyPhone: row?.companyPhone ?? null,
      companyGstNumber: row?.companyGstNumber ?? null,
      companyContactName: row?.companyContactName ?? null,
      companyLogoUrl: row?.companyLogoUrl ?? null,
      poLetterheadUrl: row?.poLetterheadUrl ?? null,
      poFooterImageUrl: row?.poFooterImageUrl ?? null,
      poRequireApproval: row?.poRequireApproval ?? true,
      poApprovalThreshold: Number(row?.poApprovalThreshold ?? 0),
      poDefaultTerms: row?.poDefaultTerms ?? null,
    };
  },

  async updatePoBranding(data: Record<string, unknown>) {
    const sel = {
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
      poDefaultTerms: true,
    } as const;
    return prisma.platformConfig.upsert({
      where: { id: 1 },
      update: data,
      create: { id: 1, ...data },
      select: sel,
    });
  },
};
