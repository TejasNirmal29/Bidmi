import { z } from "zod";
import { fileUrlSchemaMessage, isAllowedFileUrl } from "@/utils/fileUrl.mts";

const uuidField = (label: string) => z.uuid(`Invalid ${label} format`);
const fileUrlField = () =>
  z
    .string()
    .min(1)
    .max(1000)
    .refine(isAllowedFileUrl, { message: fileUrlSchemaMessage });
const isoDate = (label: string) =>
  z.coerce.date({ message: `${label} must be a valid ISO date` });

export {
  IdParamDto,
  RfqIdParamDto,
  RfqAndDocIdParamDto,
} from "@/modules/shared/dto/params.dto.mts";
export type {
  IdParamDtoType,
  RfqIdParamDtoType,
  RfqAndDocIdParamDtoType,
} from "@/modules/shared/dto/params.dto.mts";

const QuotationLineInputDto = z.object({
  rfqLineItemId: uuidField("rfqLineItemId"),
  quantity: z.number().positive().max(999_999_999.999).optional(),
  unitPrice: z.number().nonnegative().max(9_999_999_999.99),
  gstPercent: z.number().min(0).max(100).optional(),
  discountPercent: z.number().min(0).max(100).optional(),
  freightAmount: z.number().nonnegative().max(99_999_999.99).optional(),
  warrantyMonths: z.number().int().min(1).max(2_147_483_647).optional(),
  brandOffered: z.string().max(200).trim().optional(),
  lineRemarks: z.string().max(500).trim().optional(),
});

export const SubmitQuotationDto = z
  .object({
    asDraft: z.boolean().default(true),
    lines: z.array(QuotationLineInputDto).default([]),
    warrantyMonths: z.number().int().nonnegative().optional(),
    supportMonths: z.number().int().nonnegative().optional(),
    paymentTerms: z.string().max(500).trim().optional(),
    deliveryLeadDays: z.number().int().min(1).optional(),
    quoteValidUntil: isoDate("Quote valid until").optional(),
    commercialRemarks: z.string().max(2000).trim().optional(),
    isTechnicallyCompliant: z.boolean().optional(),
    technicalComplianceNote: z.string().max(2000).trim().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.asDraft) return;

    if (data.deliveryLeadDays == null || data.deliveryLeadDays < 1) {
      ctx.addIssue({
        code: "custom",
        message: "Overall delivery lead time (days) is required to submit",
        path: ["deliveryLeadDays"],
      });
    }

    if (!data.paymentTerms?.trim()) {
      ctx.addIssue({
        code: "custom",
        message: "Payment terms are required to submit",
        path: ["paymentTerms"],
      });
    }

    if (data.quoteValidUntil && data.quoteValidUntil <= new Date()) {
      ctx.addIssue({
        code: "custom",
        message: "Quote validity date must be in the future",
        path: ["quoteValidUntil"],
      });
    }

    for (let i = 0; i < data.lines.length; i++) {
      const line = data.lines[i]!;
      if (line.unitPrice <= 0) {
        ctx.addIssue({
          code: "custom",
          message: "Each line must have a unit price greater than zero",
          path: ["lines", i, "unitPrice"],
        });
      }
      if (line.quantity == null || !(line.quantity > 0)) {
        ctx.addIssue({
          code: "custom",
          message: "Each line must include available quantity greater than zero",
          path: ["lines", i, "quantity"],
        });
      }
      if (line.warrantyMonths == null || line.warrantyMonths < 1) {
        ctx.addIssue({
          code: "custom",
          message: "Each line must include warranty (months) of at least 1",
          path: ["lines", i, "warrantyMonths"],
        });
      }
    }
  });

export const WithdrawQuotationDto = z.object({
  reason: z.string().min(1).max(500).trim(),
});

export const AddQuotationDocumentDto = z.object({
  documentType: z.string().min(1).max(100).trim(),
  displayName: z.string().min(1).max(255).trim(),
  fileUrl: fileUrlField(),
  fileSizeBytes: z.number().int().nonnegative().optional(),
  mimeType: z.string().max(100).trim().optional(),
  isTechnical: z.boolean().optional(),
});

export const ReplaceQuotationDocumentDto = z.object({
  displayName: z.string().min(1).max(255).trim(),
  fileUrl: fileUrlField(),
  fileSizeBytes: z.number().int().nonnegative().optional(),
  mimeType: z.string().max(100).trim().optional(),
});

export const VendorQuotationsQueryDto = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(["DRAFT", "SUBMITTED", "REVISED", "WITHDRAWN"]).optional(),
  })
  .transform((r) => ({ ...r }));

export type SubmitQuotationDtoType = z.infer<typeof SubmitQuotationDto>;
export type WithdrawQuotationDtoType = z.infer<typeof WithdrawQuotationDto>;
export type AddQuotationDocumentDtoType = z.infer<
  typeof AddQuotationDocumentDto
>;
export type ReplaceQuotationDocumentDtoType = z.infer<
  typeof ReplaceQuotationDocumentDto
>;
export type VendorQuotationsQueryDtoType = z.infer<
  typeof VendorQuotationsQueryDto
>;
