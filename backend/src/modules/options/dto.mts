import { z } from "zod";
import { RfqType } from "@/constants/rfq-options.mts";

export const VendorSearchQueryDto = z.object({
  search: z.string().trim().optional(),
  category: z.string().trim().optional(),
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
