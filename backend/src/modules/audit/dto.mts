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

// AUDIT LOG
// ─────────────────────────────────────────────────────────────────────────────

export const AuditLogQueryDto = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    rfqId: cuidField("rfqId").optional(),
    vendorId: cuidField("vendorId").optional(),
    action: z.string().trim().optional(),
    fromDate: z.string().date("fromDate must be YYYY-MM-DD").optional(),
    toDate: z.string().date("toDate must be YYYY-MM-DD").optional(),
  })
  .transform((r) => ({
    ...r,
    fromDate: r.fromDate ? new Date(r.fromDate) : undefined,
    toDate: r.toDate
      ? new Date(new Date(r.toDate).setHours(23, 59, 59, 999))
      : undefined,
  }));
export type AuditLogQueryDtoType = z.infer<typeof AuditLogQueryDto>;

