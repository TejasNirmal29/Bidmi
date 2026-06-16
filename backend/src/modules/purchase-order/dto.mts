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

export {
  IdParamDto,
  RfqIdParamDto,
} from "@/modules/shared/dto/params.dto.mts";
export type {
  IdParamDtoType,
  RfqIdParamDtoType,
} from "@/modules/shared/dto/params.dto.mts";

// PURCHASE ORDER
// ─────────────────────────────────────────────────────────────────────────────

export const GeneratePurchaseOrderDto = z.object({
  paymentTerms: z.string().max(200).trim().optional(),
  deliveryTerms: z.string().max(200).trim().optional(),
  internalNotes: z.string().max(1000).trim().optional(),
  expectedDeliveryDate: isoDate("Expected delivery date")
    .refine((d) => d > new Date(), {
      message: "Expected delivery date must be in the future",
    })
    .optional(),
});
export type GeneratePurchaseOrderDtoType = z.infer<
  typeof GeneratePurchaseOrderDto
>;

export const IssuePurchaseOrderDto = z.object({}).strict();
export type IssuePurchaseOrderDtoType = z.infer<typeof IssuePurchaseOrderDto>;

export const AcknowledgePurchaseOrderDto = z.object({
  note: z.string().max(500).trim().optional(),
});
export type AcknowledgePurchaseOrderDtoType = z.infer<
  typeof AcknowledgePurchaseOrderDto
>;

export const MarkDeliveredDto = z.object({
  note: z.string().max(500).trim().optional(),
});
export type MarkDeliveredDtoType = z.infer<typeof MarkDeliveredDto>;

export const AddPoDocumentDto = z.object({
  documentType: z.string().min(1).max(100).trim(),
  displayName: z.string().min(1).max(255).trim(),
  fileUrl: fileUrlField(),
  fileSizeBytes: z.number().int().positive().optional(),
  mimeType: z.string().max(100).optional(),
});
export type AddPoDocumentDtoType = z.infer<typeof AddPoDocumentDto>;

// ─────────────────────────────────────────────────────────────────────────────

