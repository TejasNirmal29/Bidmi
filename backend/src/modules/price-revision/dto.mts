import { z } from "zod";
import { RfqIdParamDto } from "@/modules/shared/dto/params.dto.mts";

const cuidField = (label: string) => z.cuid(`Invalid ${label} format`);
const positiveDecimal = (label: string) =>
  z.number({ message: `${label} must be a number` }).positive(`${label} must be greater than 0`);

export { RfqIdParamDto };
export type { RfqIdParamDtoType } from "@/modules/shared/dto/params.dto.mts";

export const RequestPriceRevisionDto = z.object({
  vendorId: cuidField("vendorId"),
  offeredAmount: positiveDecimal("Offered amount"),
  reasonText: z.string().max(500).trim().optional(),
  respondBy: z.coerce
    .date({ message: "Respond-by deadline must be a valid ISO date" })
    .refine((d) => d > new Date(), {
      message: "Respond-by deadline must be in the future",
    })
    .optional(),
  internalNote: z.string().max(500).trim().optional(),
});
export type RequestPriceRevisionDtoType = z.infer<
  typeof RequestPriceRevisionDto
>;

export const PriceRevisionParamDto = z.object({
  rfqId: cuidField("rfqId"),
  revisionId: cuidField("revisionId"),
});
export type PriceRevisionParamDtoType = z.infer<typeof PriceRevisionParamDto>;
