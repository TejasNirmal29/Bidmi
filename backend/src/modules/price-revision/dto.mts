import { z } from "zod";
import { fileUrlSchemaMessage, isAllowedFileUrl } from "@/utils/fileUrl.mts";

const cuidField = (label: string) => z.cuid(`Invalid ${label} format`);
const fileUrlField = () =>
  z.string().min(1).max(1000).refine(isAllowedFileUrl, { message: fileUrlSchemaMessage });
const positiveDecimal = (label: string) =>
  z.number({ message: `${label} must be a number` }).positive(`${label} must be greater than 0`);
const nonNegativeDecimal = (label: string) =>
  z.number({ message: `${label} must be a number` }).nonnegative(`${label} cannot be negative`);
const isoDate = (label: string) =>
  z.coerce.date({ message: `${label} must be a valid ISO date` });

export { RfqIdParamDto } from "@/modules/shared/dto/params.dto.mts";
export type { RfqIdParamDtoType } from "@/modules/shared/dto/params.dto.mts";

// PRICE REVISION
// ─────────────────────────────────────────────────────────────────────────────

export const RequestPriceRevisionDto = z.object({
  vendorId: cuidField("vendorId"),
  reasonText: z.string().max(500).trim().optional(),
  respondBy: isoDate("Respond-by deadline")
    .refine((d) => d > new Date(), {
      message: "Respond-by deadline must be in the future",
    })
    .optional(),
  internalNote: z.string().max(500).trim().optional(),
});
export type RequestPriceRevisionDtoType = z.infer<
  typeof RequestPriceRevisionDto
>;

// ─────────────────────────────────────────────────────────────────────────────

