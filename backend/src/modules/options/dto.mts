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
