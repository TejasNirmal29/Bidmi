import { z } from "zod";
import { fileUrlField } from "@/utils/fileUrl.mts";

export const VendorIdParamDto = z.object({
  vendorId: z.string().min(1).max(64),
});

export const VendorDocumentParamDto = z.object({
  vendorId: z.string().min(1).max(64),
  id: z.string().min(1).max(64),
});

export const AddVendorDocumentDto = z.object({
  fileUrl: fileUrlField(),
  displayName: z.string().min(1).max(200),
  documentType: z.string().min(1).max(80),
  mimeType: z.string().max(100).optional(),
  fileSizeBytes: z.number().int().positive().optional(),
  expiresAt: z.coerce.date().optional(),
});

export type VendorIdParamDtoType = z.infer<typeof VendorIdParamDto>;
export type VendorDocumentParamDtoType = z.infer<typeof VendorDocumentParamDto>;
export type AddVendorDocumentDtoType = z.infer<typeof AddVendorDocumentDto>;
