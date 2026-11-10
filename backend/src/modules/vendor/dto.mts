import { z } from "zod";
import {
  validateGstNumber,
  validatePanNumber,
  validateIfscCode,
  validateBankAccountNumber,
  validateSwiftCode,
  normalizeBankAccountNumber,
} from "@/modules/shared/lib/vendor-profile.mts";

function emptyToUndefined(value: unknown) {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string" && !value.trim()) return undefined;
  return value;
}

function splitCategoryToken(value: string): string[] {
  return value
    .split(/[,|;]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function normalizeIravyaContactPhone(value: string): string | null {
  const compact = value.replace(/[\s().-]/g, "");
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
  const indiaMobile = compact.replace(/^0/, "");
  if (/^[6-9]\d{9}$/.test(indiaMobile)) return `+91${indiaMobile}`;
  if (/^91[6-9]\d{9}$/.test(compact)) return `+${compact}`;
  return null;
}

/** Accept a string, comma-separated string, or string[] and return unique trimmed categories. */
export function normalizeVendorCategories(value: unknown): string[] {
  const parts: string[] = [];
  const push = (raw: unknown) => {
    if (raw == null) return;
    if (Array.isArray(raw)) {
      raw.forEach(push);
      return;
    }
    const text = String(raw).trim();
    if (!text) return;
    if (/[,|;]/.test(text)) {
      parts.push(...splitCategoryToken(text));
      return;
    }
    parts.push(text);
  };
  push(value);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of parts) {
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export const VendorListQueryDto = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    search: z.string().trim().optional(),
    supplyCategory: z.string().trim().optional(),
    /** Default: directory (pending + active). Use inactive / all to find removed vendors. */
    status: z.enum(["directory", "inactive", "all"]).default("directory"),
  })
  .transform((r) => ({ ...r }));
export type VendorListQueryDtoType = z.infer<typeof VendorListQueryDto>;

export const VendorInvitationsQueryDto = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    filter: z.enum(["all", "open", "quoted", "pending", "past"]).default("all"),
    search: z.string().trim().optional(),
  })
  .transform((r) => ({ ...r }));
export type VendorInvitationsQueryDtoType = z.infer<
  typeof VendorInvitationsQueryDto
>;

export const CreateVendorDto = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Trading Name is required")
      .max(200, "Trading Name must be at most 200 characters"),
    legalName: z
      .string()
      .trim()
      .min(1, "Legal Name is required")
      .max(200, "Legal Name must be at most 200 characters"),
    gst: z.string().min(1).max(20).trim().toUpperCase(),
    pan: z.string().min(1).max(15).trim().toUpperCase(),
    category: z.preprocess(
      emptyToUndefined,
      z.union([
        z.string().min(1).max(100).trim(),
        z.array(z.string().min(1).max(100).trim()).min(1).max(20),
      ]).optional(),
    ),
    categories: z.preprocess(
      emptyToUndefined,
      z.array(z.string().min(1).max(100).trim()).max(20).optional(),
    ),
    contactPerson: z.string().min(1).max(120).trim(),
    email: z.string().trim().email().max(200).toLowerCase(),
    secondaryEmail: z.preprocess(
      emptyToUndefined,
      z.string().trim().email().max(200).toLowerCase().optional(),
    ),
    secondaryContactName: z.preprocess(emptyToUndefined, z.string().trim().min(2).max(120).optional()),
    secondaryPhone: z.preprocess(emptyToUndefined, z.string().max(30).trim().optional()),
    phone: z.string().min(1).max(30).trim(),
    bank: z.preprocess(
      emptyToUndefined,
      z.string().max(120).trim().optional(),
    ),
    bankName: z.preprocess(
      emptyToUndefined,
      z.string().max(120).trim().optional(),
    ),
    bankAccountHolder: z.preprocess(
      emptyToUndefined,
      z.string().max(200).trim().optional(),
    ),
    bankAccountNumber: z.preprocess(
      emptyToUndefined,
      z.string().max(40).trim().optional(),
    ),
    bankIfscCode: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .max(20)
        .trim()
        .toUpperCase()
        .optional(),
    ),
    bankBranchName: z.preprocess(
      emptyToUndefined,
      z.string().max(120).trim().optional(),
    ),
    bankSwiftCode: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .max(20)
        .trim()
        .toUpperCase()
        .optional(),
    ),
    location: z.string().min(1).max(120).trim(),
    website: z.preprocess(
      emptyToUndefined,
      z.string().max(500).trim().optional(),
    ),
    address: z.string().min(1).max(500).trim(),
  })
  .superRefine((data, ctx) => {
    const categories = normalizeVendorCategories([
      data.categories,
      data.category,
    ]);
    if (!categories.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["categories"],
        message: "Select at least one supply category",
      });
    } else if (categories.length > 20) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["categories"],
        message: "Select at most 20 supply categories",
      });
    }
    if (data.secondaryEmail && data.secondaryEmail === data.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["secondaryEmail"],
        message: "Secondary email must be different from primary email",
      });
    }
    if (!validateGstNumber(data.gst)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["gst"],
        message: "Enter a valid GST number",
      });
    }
    if (!validatePanNumber(data.pan)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pan"],
        message: "Enter a valid PAN",
      });
    }
    if (!validateBankAccountNumber(data.bankAccountNumber)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bankAccountNumber"],
        message: "Account number should be 9–18 digits",
      });
    }
    if (data.bankIfscCode && !validateIfscCode(data.bankIfscCode)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bankIfscCode"],
        message: "Enter a valid IFSC code (e.g. HDFC0001234)",
      });
    }
    if (!validateSwiftCode(data.bankSwiftCode)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bankSwiftCode"],
        message: "Enter a valid SWIFT / BIC code",
      });
    }
  })
  .transform((data) => {
    const categories = normalizeVendorCategories([
      data.categories,
      data.category,
    ]);
    return {
      ...data,
      category: categories[0] ?? "",
      categories,
      email: data.email.trim().toLowerCase(),
      secondaryEmail: data.secondaryEmail?.trim().toLowerCase() || undefined,
      phone: data.phone.trim(),
      secondaryPhone: data.secondaryPhone?.trim() || undefined,
      bankAccountNumber:
        normalizeBankAccountNumber(data.bankAccountNumber ?? null) ?? undefined,
      bankIfscCode: data.bankIfscCode?.trim().toUpperCase() || undefined,
      bankSwiftCode: data.bankSwiftCode?.trim().toUpperCase() || undefined,
    };
  });

export const PlatformCreateVendorDto = z.object({
  vendor: CreateVendorDto,
  catalogCategoryIds: z.array(z.uuid()).min(1).max(500),
})
  .superRefine(({ vendor }, ctx) => {
    if (!normalizeIravyaContactPhone(vendor.phone)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["vendor", "phone"], message: "Enter a valid phone number with country code, or a 10-digit Indian mobile number" });
    }
    if (vendor.secondaryPhone && !normalizeIravyaContactPhone(vendor.secondaryPhone)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["vendor", "secondaryPhone"], message: "Enter a valid phone number with country code, or a 10-digit Indian mobile number" });
    }
    if (vendor.contactPerson.trim().length < 2) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["vendor", "contactPerson"], message: "Enter the primary contact's full name" });
    } else if (!/^[\p{L}][\p{L}\p{M}\s.'’\-]{1,119}$/u.test(vendor.contactPerson.trim())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["vendor", "contactPerson"], message: "Use letters, spaces, apostrophes, periods, or hyphens for the contact name" });
    }
    if (vendor.secondaryContactName && !/^[\p{L}][\p{L}\p{M}\s.'’\-]{1,119}$/u.test(vendor.secondaryContactName.trim())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["vendor", "secondaryContactName"], message: "Enter a valid secondary contact name" });
    }
    if ((vendor.secondaryContactName || vendor.secondaryEmail || vendor.secondaryPhone) && !(vendor.secondaryContactName && vendor.secondaryEmail)) {
      const missing = !vendor.secondaryContactName ? "secondaryContactName" : "secondaryEmail";
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["vendor", missing], message: "Enter both the secondary contact name and email, or leave all secondary contact fields blank" });
    }
  })
  .transform(({ vendor, catalogCategoryIds }) => ({
    vendor: {
      ...vendor,
      phone: normalizeIravyaContactPhone(vendor.phone) ?? vendor.phone,
      secondaryPhone: vendor.secondaryPhone ? normalizeIravyaContactPhone(vendor.secondaryPhone) ?? vendor.secondaryPhone : undefined,
    },
    catalogCategoryIds,
  }));
export type PlatformCreateVendorDtoType = z.infer<typeof PlatformCreateVendorDto>;
export const PlatformVendorCatalogCoverageDto = z.object({ catalogCategoryIds: z.array(z.uuid()).min(1).max(500) }).superRefine(({ catalogCategoryIds }, ctx) => {
  if (new Set(catalogCategoryIds).size !== catalogCategoryIds.length) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["catalogCategoryIds"], message: "Remove duplicate category selections" });
});

export const PlatformIravyaVendorListQueryDto = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).optional(),
  status: z.enum(["ALL", "ACTIVE", "PENDING", "INACTIVE", "BLACKLISTED"]).default("ALL"),
  categoryId: z.uuid().optional(),
  category: z.string().trim().max(120).optional(),
  industry: z.string().trim().max(100).optional(),
});
export type PlatformIravyaVendorListQueryDtoType = z.infer<typeof PlatformIravyaVendorListQueryDto>;
export const PlatformIravyaVendorIdDto = z.object({ vendorId: z.uuid() });
export const PlatformIravyaVendorStatusDto = z.object({ status: z.enum(["ACTIVE", "INACTIVE"]) });

export type CreateVendorDtoType = z.infer<typeof CreateVendorDto>;

const VendorAddressInputDto = z.object({
  id: z.uuid().optional(),
  type: z
    .enum(["HEAD_OFFICE", "BRANCH", "WAREHOUSE", "FACTORY"])
    .default("HEAD_OFFICE"),
  country: z.string().max(80).trim().default("IN"),
  state: z.string().max(80).trim().nullable().optional(),
  city: z.string().max(80).trim().nullable().optional(),
  pincode: z.string().max(20).trim().nullable().optional(),
  addressLine1: z.string().min(1).max(500).trim(),
  addressLine2: z.string().max(500).trim().nullable().optional(),
  isPrimary: z.boolean().optional(),
});

const VendorContactInputDto = z.object({
  id: z.uuid().optional(),
  role: z
    .enum(["PRIMARY", "SALES", "FINANCE", "OPERATIONS", "PROCUREMENT"])
    .default("PRIMARY"),
  name: z.string().min(1).max(120).trim(),
  designation: z.string().max(120).trim().nullable().optional(),
  email: z.string().email().max(200).trim().nullable().optional(),
  phone: z.string().max(30).trim().nullable().optional(),
  isPrimary: z.boolean().optional(),
});

export const UpdateVendorProfileDto = z.object({
  tradingName: z.string().min(2).max(200).trim().optional(),
  legalName: z.string().max(200).trim().nullable().optional(),
  description: z.string().max(2000).trim().nullable().optional(),
  businessType: z.string().max(100).trim().nullable().optional(),
  establishedYear: z
    .number()
    .int()
    .min(1800)
    .max(new Date().getFullYear())
    .nullable()
    .optional(),
  employeeCount: z.number().int().min(1).max(1_000_000).nullable().optional(),
  annualTurnoverBand: z.string().max(100).trim().nullable().optional(),
  website: z.string().max(500).trim().nullable().optional(),
  corporateEmail: z.string().email().max(200).trim().nullable().optional(),
  secondaryEmail: z.preprocess(
    (value) => (typeof value === "string" && !value.trim() ? null : value),
    z.string().email().max(200).trim().nullable().optional(),
  ),
  primaryPhone: z.string().max(30).trim().nullable().optional(),
  gstNumber: z.string().max(20).trim().nullable().optional(),
  panNumber: z.string().max(15).trim().nullable().optional(),
  cinNumber: z.string().max(30).trim().nullable().optional(),
  msmeNumber: z.string().max(30).trim().nullable().optional(),
  taxRegistrationDetails: z.string().max(1000).trim().nullable().optional(),
  otherRegistrations: z.string().max(1000).trim().nullable().optional(),
  logoUrl: z.string().max(1000).nullable().optional(),
  bannerUrl: z.string().max(1000).nullable().optional(),
  bankAccountHolder: z.string().max(200).trim().nullable().optional(),
  bankName: z.string().max(120).trim().nullable().optional(),
  bankAccountNumber: z.string().max(40).trim().nullable().optional(),
  bankIfscCode: z.string().max(20).trim().nullable().optional(),
  bankBranchName: z.string().max(120).trim().nullable().optional(),
  bankSwiftCode: z.string().max(20).trim().nullable().optional(),
  productCategories: z.array(z.string().max(100).trim()).max(30).optional(),
  servicesOffered: z.array(z.string().max(100).trim()).max(30).optional(),
  brands: z.array(z.string().max(100).trim()).max(30).optional(),
  manufacturingCapabilities: z.string().max(2000).trim().nullable().optional(),
  deliveryRegions: z.array(z.string().max(100).trim()).max(30).optional(),
  certifications: z.array(z.string().max(100).trim()).max(30).optional(),
  addresses: z.array(VendorAddressInputDto).max(10).optional(),
  contacts: z.array(VendorContactInputDto).max(15).optional(),
})
  .superRefine((data, ctx) => {
    if (!validateBankAccountNumber(data.bankAccountNumber)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bankAccountNumber"],
        message: "Account number should be 9–18 digits",
      });
    }
    if (data.bankIfscCode && !validateIfscCode(data.bankIfscCode)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bankIfscCode"],
        message: "Enter a valid IFSC code (e.g. HDFC0001234)",
      });
    }
    if (!validateSwiftCode(data.bankSwiftCode)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bankSwiftCode"],
        message: "Enter a valid SWIFT / BIC code",
      });
    }
  })
  .transform((data) => ({
    ...data,
    bankAccountNumber:
      data.bankAccountNumber === undefined
        ? undefined
        : normalizeBankAccountNumber(data.bankAccountNumber),
    bankIfscCode:
      data.bankIfscCode === undefined || data.bankIfscCode === null
        ? data.bankIfscCode
        : data.bankIfscCode.trim().toUpperCase() || null,
    bankSwiftCode:
      data.bankSwiftCode === undefined || data.bankSwiftCode === null
        ? data.bankSwiftCode
        : data.bankSwiftCode.trim().toUpperCase() || null,
  }));
export type UpdateVendorProfileDtoType = z.infer<typeof UpdateVendorProfileDto>;
