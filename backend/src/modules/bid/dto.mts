// src/modules/bid/dto.ts
// ─────────────────────────────────────────────────────────────────────────────
// Zod DTOs for the entire Bid module.
// Mirrors every buyer + vendor action visible in the GitHub frontend exactly.
// Conventions from enquiry/dto.mts are followed throughout:
//   • cuidField()   — reusable cuid validator
//   • .refine()     — cross-field guards
//   • .transform()  — parse dates, lowercase, coerce pagination
//   • type exports  — z.infer<> alias for every schema
// ─────────────────────────────────────────────────────────────────────────────

import { z } from "zod";

// ─────────────────────────────────────────────────────────────────────────────
// Reusable primitives
// ─────────────────────────────────────────────────────────────────────────────

const cuidField = (label: string) =>
  z.string().cuid(`Invalid ${label} format`);

const positiveDecimal = (label: string) =>
  z
    .number({ message: `${label} must be a number` })
    .positive(`${label} must be greater than 0`);

const nonNegativeDecimal = (label: string) =>
  z
    .number({ message: `${label} must be a number` })
    .nonnegative(`${label} cannot be negative`);

const isoDate = (label: string) =>
  z.coerce.date({ message: `${label} must be a valid ISO date` });

// ─────────────────────────────────────────────────────────────────────────────
// COMMON PARAM / PAGINATION DTOs
// ─────────────────────────────────────────────────────────────────────────────

export const IdParamDto = z.object({
  id: cuidField("id"),
});
export type IdParamDtoType = z.infer<typeof IdParamDto>;

export const RfqIdParamDto = z.object({
  rfqId: cuidField("rfqId"),
});
export type RfqIdParamDtoType = z.infer<typeof RfqIdParamDto>;

export const RfqAndIdParamDto = z.object({
  rfqId: cuidField("rfqId"),
  id: cuidField("id"),
});
export type RfqAndIdParamDtoType = z.infer<typeof RfqAndIdParamDto>;

export const RfqAndVendorParamDto = z.object({
  rfqId: cuidField("rfqId"),
  vendorId: cuidField("vendorId"),
});
export type RfqAndVendorParamDtoType = z.infer<typeof RfqAndVendorParamDto>;

// ─────────────────────────────────────────────────────────────────────────────
// RFQ DTOs  (buyer-side)
// ─────────────────────────────────────────────────────────────────────────────

const RfqLineItemInputDto = z.object({
  lineCode: z.string().min(1).max(20).trim(),
  name: z.string().min(2).max(200).trim(),
  description: z.string().max(500).trim().optional(),
  quantity: positiveDecimal("quantity"),
  uom: z.string().min(1).max(30).trim(),
  sortPosition: z.number().int().nonnegative().default(0),
});
export type RfqLineItemInputDtoType = z.infer<typeof RfqLineItemInputDto>;

export const CreateRfqDto = z
  .object({
    title: z
      .string({ message: "RFQ title is required" })
      .min(5, "Title must be at least 5 characters")
      .max(300)
      .trim(),

    category: z
      .string({ message: "Category is required" })
      .min(1)
      .max(100)
      .trim(),

    requestingDept: z
      .string({ message: "Requesting department is required" })
      .min(1)
      .max(100)
      .trim(),

    projectReference: z.string().max(200).trim().optional(),
    currency: z.string().length(3, "Currency must be a 3-letter ISO code").default("INR"),
    deliveryLocation: z.string().max(200).trim().optional(),
    description: z.string().max(2000).trim().optional(),

    submissionDeadline: isoDate("Submission deadline").optional(),
    expectedDelivery: isoDate("Expected delivery date").optional(),

    allowQuotationRevisions: z.boolean().default(true),
    allowClarifications: z.boolean().default(true),
    isBlindBidding: z.boolean().default(false),
    isMultiRoundNegotiation: z.boolean().default(false),
    requireTechnicalBid: z.boolean().default(false),

    invitedVendorIds: z
      .array(cuidField("vendorId"))
      .min(1, "Invite at least one vendor"),

    timerDurationValue: z.number().int().positive().optional(),
    timerDurationUnit: z.enum(["HOURS", "DAYS"]).default("DAYS"),

    lineItems: z
      .array(RfqLineItemInputDto)
      .min(1, "Add at least one line item"),
  })
  .refine(
    (d) =>
      !d.submissionDeadline ||
      !d.expectedDelivery ||
      d.expectedDelivery > d.submissionDeadline,
    {
      message: "Expected delivery must be after the submission deadline",
      path: ["expectedDelivery"],
    },
  )
  .refine(
    (d) =>
      !d.submissionDeadline || d.submissionDeadline > new Date(),
    {
      message: "Submission deadline must be in the future",
      path: ["submissionDeadline"],
    },
  );
export type CreateRfqDtoType = z.infer<typeof CreateRfqDto>;

export const UpdateRfqDto = z
  .object({
    title: z.string().min(5).max(300).trim().optional(),
    category: z.string().min(1).max(100).trim().optional(),
    requestingDept: z.string().min(1).max(100).trim().optional(),
    projectReference: z.string().max(200).trim().nullable().optional(),
    currency: z.string().length(3).optional(),
    deliveryLocation: z.string().max(200).trim().nullable().optional(),
    description: z.string().max(2000).trim().nullable().optional(),
    submissionDeadline: isoDate("Submission deadline").optional(),
    expectedDelivery: isoDate("Expected delivery date").optional(),
    allowQuotationRevisions: z.boolean().optional(),
    allowClarifications: z.boolean().optional(),
    isBlindBidding: z.boolean().optional(),
    isMultiRoundNegotiation: z.boolean().optional(),
    requireTechnicalBid: z.boolean().optional(),
  })
  .refine((d) => Object.values(d).some((v) => v !== undefined), {
    message: "At least one field must be provided",
  });
export type UpdateRfqDtoType = z.infer<typeof UpdateRfqDto>;

const RFQ_STATUS_VALUES = [
  "DRAFT",
  "PUBLISHED",
  "OPEN",
  "EVALUATION",
  "AWARDED",
  "CLOSED",
  "CANCELLED",
] as const;

export const RfqListQueryDto = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(RFQ_STATUS_VALUES).optional(),
    statusIn: z
      .string()
      .trim()
      .optional()
      .transform((value) => {
        if (!value) return undefined;
        const parsed = value
          .split(",")
          .map((s) => s.trim())
          .filter((s): s is (typeof RFQ_STATUS_VALUES)[number] =>
            (RFQ_STATUS_VALUES as readonly string[]).includes(s),
          );
        return parsed.length ? parsed : undefined;
      }),
    category: z.string().trim().optional(),
    search: z.string().trim().optional(),
    fromDate: z.string().date("fromDate must be YYYY-MM-DD").optional(),
    toDate: z.string().date("toDate must be YYYY-MM-DD").optional(),
  })
  .transform((r) => ({
    page: r.page,
    limit: r.limit,
    status: r.status,
    statusIn: r.statusIn,
    category: r.category,
    search: r.search,
    fromDate: r.fromDate ? new Date(r.fromDate) : undefined,
    toDate: r.toDate
      ? new Date(new Date(r.toDate).setHours(23, 59, 59, 999))
      : undefined,
  }));
export type RfqListQueryDtoType = z.infer<typeof RfqListQueryDto>;

export const PublishRfqDto = z.object({}).strict();
export type PublishRfqDtoType = z.infer<typeof PublishRfqDto>;

export const ReopenBiddingDto = z.object({
  durationValue: z.number().int().positive("Duration must be a positive integer"),
  durationUnit: z.enum(["HOURS", "DAYS"], {
    message: "durationUnit must be HOURS or DAYS",
  }),
});
export type ReopenBiddingDtoType = z.infer<typeof ReopenBiddingDto>;

export const AwardRfqDto = z.object({
  vendorId: cuidField("vendorId"),
  awardNotes: z.string().max(1000).trim().optional(),
});
export type AwardRfqDtoType = z.infer<typeof AwardRfqDto>;

export const CancelRfqDto = z.object({
  reason: z.string().max(500).trim().optional(),
});
export type CancelRfqDtoType = z.infer<typeof CancelRfqDto>;

export const InviteVendorDto = z.object({
  vendorId: cuidField("vendorId"),
});
export type InviteVendorDtoType = z.infer<typeof InviteVendorDto>;

export const VendorListQueryDto = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    search: z.string().trim().optional(),
    supplyCategory: z.string().trim().optional(),
  })
  .transform((r) => ({
    page: r.page,
    limit: r.limit,
    search: r.search,
    supplyCategory: r.supplyCategory,
  }));
export type VendorListQueryDtoType = z.infer<typeof VendorListQueryDto>;

export const MoveToEvaluationDto = z.object({}).strict();
export type MoveToEvaluationDtoType = z.infer<typeof MoveToEvaluationDto>;

// ─────────────────────────────────────────────────────────────────────────────
// RFQ LINE ITEMS
// ─────────────────────────────────────────────────────────────────────────────

export const UpsertRfqLineItemsDto = z.object({
  lineItems: z
    .array(RfqLineItemInputDto)
    .min(1, "At least one line item is required"),
});
export type UpsertRfqLineItemsDtoType = z.infer<typeof UpsertRfqLineItemsDto>;

// ─────────────────────────────────────────────────────────────────────────────
// RFQ ATTACHMENT
// ─────────────────────────────────────────────────────────────────────────────

export const AddRfqAttachmentDto = z.object({
  documentType: z.string().min(1).max(100).trim(),
  displayName: z.string().min(1).max(255).trim(),
  fileUrl: z.string().url("fileUrl must be a valid URL"),
  fileSizeBytes: z.number().int().positive().optional(),
  mimeType: z.string().max(100).optional(),
});
export type AddRfqAttachmentDtoType = z.infer<typeof AddRfqAttachmentDto>;

// ─────────────────────────────────────────────────────────────────────────────
// QUOTATION DTOs  (vendor-side)
// ─────────────────────────────────────────────────────────────────────────────

const QuotationLineInputDto = z.object({
  rfqLineItemId: cuidField("rfqLineItemId"),
  unitPrice: positiveDecimal("Unit price"),
  gstPercent: z.number().min(0).max(100).default(18),
  discountPercent: z.number().min(0).max(100).default(0),
  freightAmount: nonNegativeDecimal("Freight amount").default(0),
  deliveryDays: z.number().int().positive().optional(),
  lineRemarks: z.string().max(500).trim().optional(),
});
export type QuotationLineInputDtoType = z.infer<typeof QuotationLineInputDto>;

export const SubmitQuotationDto = z
  .object({
    lines: z
      .array(QuotationLineInputDto)
      .min(1, "At least one priced line is required"),
    warrantyMonths: z.number().int().positive().optional(),
    supportMonths: z.number().int().positive().optional(),
    paymentTerms: z.string().max(200).trim().optional(),
    deliveryLeadDays: z.number().int().positive().optional(),
    commercialRemarks: z.string().max(1000).trim().optional(),
    isTechnicallyCompliant: z.boolean().optional(),
    technicalComplianceNote: z.string().max(1000).trim().optional(),
    asDraft: z.boolean().default(false),
  })
  .refine(
    (d) => d.asDraft || d.lines.some((l) => l.unitPrice > 0),
    {
      message: "At least one line must have a unit price > 0 when submitting",
      path: ["lines"],
    },
  );
export type SubmitQuotationDtoType = z.infer<typeof SubmitQuotationDto>;

export const ReviseQuotationDto = SubmitQuotationDto;
export type ReviseQuotationDtoType = SubmitQuotationDtoType;

export const WithdrawQuotationDto = z.object({
  reason: z.string().max(500).trim().optional(),
});
export type WithdrawQuotationDtoType = z.infer<typeof WithdrawQuotationDto>;

export const AddQuotationDocumentDto = z.object({
  documentType: z.string().min(1).max(100).trim(),
  displayName: z.string().min(1).max(255).trim(),
  fileUrl: z.string().url("fileUrl must be a valid URL"),
  fileSizeBytes: z.number().int().positive().optional(),
  mimeType: z.string().max(100).optional(),
  isTechnical: z.boolean().default(false),
});
export type AddQuotationDocumentDtoType = z.infer<typeof AddQuotationDocumentDto>;

// ─────────────────────────────────────────────────────────────────────────────
// NEGOTIATION DTOs
// ─────────────────────────────────────────────────────────────────────────────

export const OpenNegotiationDto = z.object({
  vendorId: cuidField("vendorId"),
  roundNumber: z.number().int().min(1).default(1),
  openingMessage: z.string().min(1).max(5000).trim().optional(),
});
export type OpenNegotiationDtoType = z.infer<typeof OpenNegotiationDto>;

export const SendNegotiationMessageDto = z.object({
  messageText: z
    .string({ message: "Message text is required" })
    .min(1, "Message cannot be empty")
    .max(5000, "Message must not exceed 5000 characters")
    .trim(),
  attachmentUrl: z.string().url("attachmentUrl must be a valid URL").optional(),
});
export type SendNegotiationMessageDtoType = z.infer<typeof SendNegotiationMessageDto>;

export const CloseNegotiationDto = z.object({
  outcome: z.enum(["ACCEPTED", "REJECTED", "CLOSED"], {
    message: "outcome must be ACCEPTED, REJECTED, or CLOSED",
  }),
  closingNote: z.string().max(500).trim().optional(),
});
export type CloseNegotiationDtoType = z.infer<typeof CloseNegotiationDto>;

// ─────────────────────────────────────────────────────────────────────────────
// CLARIFICATION DTOs
// ─────────────────────────────────────────────────────────────────────────────

export const AskClarificationDto = z.object({
  questionText: z
    .string({ message: "Question text is required" })
    .min(10, "Question must be at least 10 characters")
    .max(2000)
    .trim(),
});
export type AskClarificationDtoType = z.infer<typeof AskClarificationDto>;

export const AnswerClarificationDto = z.object({
  answerText: z
    .string({ message: "Answer text is required" })
    .min(5, "Answer must be at least 5 characters")
    .max(2000)
    .trim(),
  isVisibleToAllVendors: z.boolean().default(false),
});
export type AnswerClarificationDtoType = z.infer<typeof AnswerClarificationDto>;

// ─────────────────────────────────────────────────────────────────────────────
// PRICE REVISION DTOs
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
export type RequestPriceRevisionDtoType = z.infer<typeof RequestPriceRevisionDto>;

// ─────────────────────────────────────────────────────────────────────────────
// BID RANKING DTO
// ─────────────────────────────────────────────────────────────────────────────

const BidRankingEntryDto = z.object({
  vendorId: cuidField("vendorId"),
  rankLabel: z.string().min(1).max(10).trim(),
  quotedAmount: positiveDecimal("Quoted amount"),
  deliveryDays: z.number().int().positive().optional(),
  warrantyMonths: z.number().int().positive().optional(),
  evaluationNotes: z.string().max(500).trim().optional(),
});

export const SaveBidRankingsDto = z.object({
  rankings: z
    .array(BidRankingEntryDto)
    .min(1, "At least one ranking entry is required"),
});
export type SaveBidRankingsDtoType = z.infer<typeof SaveBidRankingsDto>;

// ─────────────────────────────────────────────────────────────────────────────
// PURCHASE ORDER DTOs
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
export type GeneratePurchaseOrderDtoType = z.infer<typeof GeneratePurchaseOrderDto>;

export const IssuePurchaseOrderDto = z.object({}).strict();
export type IssuePurchaseOrderDtoType = z.infer<typeof IssuePurchaseOrderDto>;

export const AcknowledgePurchaseOrderDto = z.object({
  note: z.string().max(500).trim().optional(),
});
export type AcknowledgePurchaseOrderDtoType = z.infer<typeof AcknowledgePurchaseOrderDto>;

export const MarkDeliveredDto = z.object({
  note: z.string().max(500).trim().optional(),
});
export type MarkDeliveredDtoType = z.infer<typeof MarkDeliveredDto>;

export const AddPoDocumentDto = z.object({
  documentType: z.string().min(1).max(100).trim(),
  displayName: z.string().min(1).max(255).trim(),
  fileUrl: z.string().url("fileUrl must be a valid URL"),
  fileSizeBytes: z.number().int().positive().optional(),
  mimeType: z.string().max(100).optional(),
});
export type AddPoDocumentDtoType = z.infer<typeof AddPoDocumentDto>;

// ─────────────────────────────────────────────────────────────────────────────
// VENDOR-SIDE QUERY DTOs
// ─────────────────────────────────────────────────────────────────────────────

export const VendorInvitationsQueryDto = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    filter: z.enum(["all", "open", "quoted", "pending", "past"]).default("all"),
    search: z.string().trim().optional(),
  })
  .transform((r) => ({ ...r }));
export type VendorInvitationsQueryDtoType = z.infer<typeof VendorInvitationsQueryDto>;

export const VendorQuotationsQueryDto = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(["DRAFT", "SUBMITTED", "REVISED", "WITHDRAWN"]).optional(),
  })
  .transform((r) => ({ ...r }));
export type VendorQuotationsQueryDtoType = z.infer<typeof VendorQuotationsQueryDto>;

// ─────────────────────────────────────────────────────────────────────────────
// AUDIT LOG query  (buyer admin)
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
    page: r.page,
    limit: r.limit,
    rfqId: r.rfqId,
    vendorId: r.vendorId,
    action: r.action,
    fromDate: r.fromDate ? new Date(r.fromDate) : undefined,
    toDate: r.toDate
      ? new Date(new Date(r.toDate).setHours(23, 59, 59, 999))
      : undefined,
  }));
export type AuditLogQueryDtoType = z.infer<typeof AuditLogQueryDto>;