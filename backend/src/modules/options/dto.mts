import { z } from "zod";
import { RfqType } from "@/constants/rfq-options.mts";
import { isAllowedFileUrl } from "@/utils/fileUrl.mts";

export const VendorSearchQueryDto = z.object({
  search: z.string().trim().optional(),
  category: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type VendorSearchQueryDtoType = z.infer<typeof VendorSearchQueryDto>;

export const SelectionModesQueryDto = z.object({
  rfqType: z
    .enum([RfqType.PUBLIC, RfqType.PRIVATE])
    .default(RfqType.PRIVATE),
});
export type SelectionModesQueryDtoType = z.infer<typeof SelectionModesQueryDto>;

const listItem = z.string().trim().min(1).max(100);

export const UpdateRfqListsDto = z.object({
  departments: z.array(listItem).min(1).max(50),
  departmentCategories: z.record(z.string(), z.array(listItem).max(50)),
});
export type UpdateRfqListsDtoType = z.infer<typeof UpdateRfqListsDto>;

const brandingUrl = z
  .string()
  .max(1000)
  .trim()
  .nullable()
  .optional()
  .refine((val) => val == null || val === "" || isAllowedFileUrl(val), {
    message: "Branding image must be an uploaded /uploads/ path",
  });

const optStr = z.string().max(200).trim().nullable().optional();
const optionalEmail = z.string().email().max(200).trim().nullable().optional();

export const UpdatePoBrandingDto = z.object({
  companyLogoUrl: brandingUrl,
  poLetterheadUrl: brandingUrl,
  poFooterImageUrl: brandingUrl,
  poRequireApproval: z.boolean().optional(),
  poApprovalThreshold: z.coerce.number().nonnegative().optional(),
  allowAdminSelfApproval: z.boolean().optional(),
  poDefaultTerms: z.string().max(12000).trim().nullable().optional(),
  companyName: optStr,
  companyType: optStr,
  companyWebsite: z
    .string()
    .max(500)
    .trim()
    .nullable()
    .optional()
    .refine(
      (val) =>
        val == null ||
        val === "" ||
        /^https?:\/\/.+/i.test(val) ||
        /^www\./i.test(val),
      { message: "Enter a valid URL (https://… or www.…)" },
    ),
  companyAddress: z.string().max(500).trim().nullable().optional(),
  companyCity: optStr,
  companyState: optStr,
  companyPincode: optStr,
  companyPhone: optStr,
  companyGstNumber: optStr,
  companyContactName: optStr,
  billingEmail: optionalEmail,
});
export type UpdatePoBrandingDtoType = z.infer<typeof UpdatePoBrandingDto>;
