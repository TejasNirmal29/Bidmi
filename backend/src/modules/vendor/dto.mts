import { z } from "zod";
import {
  validateGstNumber,
  validatePanNumber,
} from "@/modules/shared/lib/vendor-profile.mts";

function emptyToUndefined(value: unknown) {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string" && !value.trim()) return undefined;
  return value;
}

export const VendorListQueryDto = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    search: z.string().trim().optional(),
    supplyCategory: z.string().trim().optional(),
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
    name: z.string().min(1).max(200).trim(),
    legalName: z.string().min(1).max(200).trim(),
    gst: z.string().min(1).max(20).trim(),
    pan: z.string().min(1).max(15).trim(),
    category: z.string().min(1).max(100).trim(),
    contactPerson: z.string().min(1).max(120).trim(),
    email: z.string().email().max(200).trim().toLowerCase(),
    secondaryEmail: z.preprocess(
      emptyToUndefined,
      z.string().email().max(200).trim().toLowerCase().optional(),
    ),
    phone: z.string().min(1).max(30).trim(),
    bank: z.preprocess(
      emptyToUndefined,
      z.string().max(120).trim().optional(),
    ),
    location: z.string().min(1).max(120).trim(),
    website: z.preprocess(
      emptyToUndefined,
      z.string().max(500).trim().optional(),
    ),
    address: z.string().min(1).max(500).trim(),
  })
  .superRefine((data, ctx) => {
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
  });
export type CreateVendorDtoType = z.infer<typeof CreateVendorDto>;

const VendorAddressInputDto = z.object({
  id: z.string().cuid().optional(),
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
  id: z.string().cuid().optional(),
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
  supplyCategory: z.string().max(100).trim().nullable().optional(),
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
});
export type UpdateVendorProfileDtoType = z.infer<typeof UpdateVendorProfileDto>;
