import type { JWTPayload } from "@/modules/auth/interface.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { assertBuyer, assertAdmin } from "@/modules/shared/lib/guards.mts";
import { vendorRepository } from "@/modules/shared/repositories/vendor.repository.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import { organizationProfileForBuyer } from "./organization-profile-visibility.mts";
import { AUDIT } from "@/constants/main.mts";
import AuditService from "@/utils/audit.service.mts";
import { assertPoBrandingEntitlements } from "./branding-entitlement.mts";
import {
  BUYER_DOCUMENT_TYPES,
  BUYER_DOCUMENT_REQUIRED_DEFAULTS,
  CURRENCIES,
  getModesForRfqType,
  PAYMENT_TERMS,
  PRICE_REVISION_REASONS,
  TIMER_UNITS,
  UOM_OPTIONS,
  VENDOR_DOCUMENT_REQUIRED_DEFAULTS,
  VENDOR_DOCUMENT_TYPES,
} from "@/constants/rfq-options.mts";
import {
  flattenCategories,
  uniqueList,
} from "@/modules/shared/lib/rfq-lists.mts";
import type {
  SelectionModesQueryDtoType,
  UpdateRfqListsDtoType,
  UpdatePoBrandingDtoType,
  VendorSearchQueryDtoType,
} from "./dto.mts";

function toOptions(values: string[]) {
  return values.map((value) => ({ value, label: value }));
}

class OptionsService {
  getVendorSelectionModes(params: SelectionModesQueryDtoType) {
    return getModesForRfqType(params.rfqType);
  }

  async searchVendors(params: VendorSearchQueryDtoType, actor: JWTPayload) {
    assertBuyer(actor);
    const result = await vendorRepository.findPickerList(params);
    return {
      ...result,
      data: result.data.map((vendor) => ({
        id: vendor.id,
        name: vendor.tradingName,
        code: vendor.vendorCode,
        category: vendor.supplyCategories?.[0] ?? "",
        categories: vendor.supplyCategories ?? [],
      })),
    };
  }

  async getRfqFormOptions(_actor: JWTPayload) {
    assertBuyer(_actor);
    const lists = await platformConfigRepository.getRfqLists();
    return {
      departments: toOptions(lists.departments),
      categories: toOptions(lists.rfqCategories),
      departmentCategories: lists.departmentCategories,
      currencies: CURRENCIES.map((value) => ({ value, label: value })),
      uomOptions: UOM_OPTIONS.map((value) => ({ value, label: value })),
      timerUnits: TIMER_UNITS,
      paymentTerms: PAYMENT_TERMS.map((value) => ({ value, label: value })),
      priceRevisionReasons: PRICE_REVISION_REASONS.map((value) => ({
        value,
        label: value,
      })),
      buyerDocumentTypes: BUYER_DOCUMENT_TYPES.map((value) => ({
        value,
        label: value,
      })),
      vendorDocumentTypes: VENDOR_DOCUMENT_TYPES.map((value) => ({
        value,
        label: value,
      })),
      defaultBuyerRequired: [...BUYER_DOCUMENT_REQUIRED_DEFAULTS],
      defaultVendorRequired: [...VENDOR_DOCUMENT_REQUIRED_DEFAULTS],
      buyerRoles: [
        { value: "PROCUREMENT_ADMIN", label: "Admin" },
        { value: "PROCUREMENT_STAFF", label: "Procurement Officer" },
      ],
    };
  }

  async getRfqLists(actor: JWTPayload) {
    assertBuyer(actor);
    return platformConfigRepository.getRfqLists();
  }

  async updateRfqLists(
    dto: UpdateRfqListsDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    assertAdmin(actor);

    const departments = uniqueList(dto.departments);
    if (!departments.length) {
      throw new AppError("Add at least one department", 400);
    }

    const departmentCategories: Record<string, string[]> = {};
    for (const department of departments) {
      const raw =
        dto.departmentCategories[department] ??
        Object.entries(dto.departmentCategories).find(
          ([key]) => key.toLowerCase() === department.toLowerCase(),
        )?.[1] ??
        [];
      const categories = uniqueList(raw);
      if (!categories.length) {
        throw new AppError(
          `Add at least one category for department "${department}"`,
          400,
        );
      }
      departmentCategories[department] = categories;
    }

    const rfqCategories = flattenCategories(departmentCategories);
    if (!rfqCategories.length) {
      throw new AppError("Add at least one category", 400);
    }

    const updated = await platformConfigRepository.updateRfqLists({
      rfqCategories,
      departments,
      departmentCategories,
    });

    if (!actor.organizationId) {
      throw new AppError("Organization context required", 403);
    }

    void AuditService.log({
      action: AUDIT.PLATFORM_CONFIG_UPDATED,
      entityType: "Organization",
      entityId: actor.organizationId,
      performedByUserId: actor.sub,
      description: `RFQ lists updated — ${departments.length} departments, ${rfqCategories.length} categories`,
      ipAddress: ip,
    });

    return {
      rfqCategories: updated.rfqCategories,
      departments: updated.departments,
      departmentCategories,
    };
  }

  async getPoBranding(actor: JWTPayload) {
    assertBuyer(actor);
    const profile = await platformConfigRepository.getPoBranding();
    return organizationProfileForBuyer(profile, actor.buyerPermission);
  }

  async updatePoBranding(
    dto: UpdatePoBrandingDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    assertAdmin(actor);
    if (!actor.organizationId) {
      throw new AppError("Organization context required", 403);
    }
    await assertPoBrandingEntitlements(actor.organizationId, dto);
    const emptyToNull = (value?: string | null) => {
      if (value == null || value.trim() === "") return null;
      return value;
    };
    const strFields = [
      "companyLogoUrl", "poLetterheadUrl", "poFooterImageUrl",
      "poDefaultTerms", "companyName", "companyAddress", "companyCity",
      "companyState", "companyPincode", "companyPhone", "companyGstNumber",
      "companyContactName", "companyType", "billingEmail",
    ] as const;
    const patch: Record<string, unknown> = {};
    for (const key of strFields) {
      if ((dto as Record<string, unknown>)[key] !== undefined) {
        patch[key] = emptyToNull((dto as Record<string, unknown>)[key] as string);
      }
    }
    if (dto.companyWebsite !== undefined) {
      const raw = (dto.companyWebsite ?? "").trim();
      if (!raw) {
        patch.companyWebsite = null;
      } else {
        patch.companyWebsite = /^https?:\/\//i.test(raw)
          ? raw
          : `https://${raw.replace(/^\/+/, "")}`;
      }
    }
    if (dto.poRequireApproval !== undefined) patch.poRequireApproval = dto.poRequireApproval;
    if (dto.poApprovalThreshold !== undefined) patch.poApprovalThreshold = dto.poApprovalThreshold;

    const updated = await platformConfigRepository.updatePoBranding(patch);

    void AuditService.log({
      action: AUDIT.PLATFORM_CONFIG_UPDATED,
      entityType: "Organization",
      entityId: actor.organizationId,
      performedByUserId: actor.sub,
      description: dto.poDefaultTerms !== undefined
        ? "Purchase order Terms of Purchase updated"
        : (dto.companyName !== undefined || dto.companyType !== undefined || dto.billingEmail !== undefined ||
          dto.companyAddress !== undefined || dto.companyCity !== undefined || dto.companyState !== undefined ||
          dto.companyPincode !== undefined || dto.companyPhone !== undefined || dto.companyGstNumber !== undefined ||
          dto.companyContactName !== undefined || dto.companyWebsite !== undefined)
          ? "Organization business and billing profile updated"
          : "Purchase order PDF header and footer branding updated",
      ipAddress: ip,
    });

    return updated;
  }
}

export const optionsService = new OptionsService();
