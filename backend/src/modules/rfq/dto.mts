import { z } from "zod";
import { RfqStatus } from "@prisma/client";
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
  RfqAndIdParamDto,
} from "@/modules/shared/dto/params.dto.mts";
export type {
  IdParamDtoType,
  RfqIdParamDtoType,
  RfqAndIdParamDtoType,
} from "@/modules/shared/dto/params.dto.mts";

const RfqLineItemInputDto = z.object({
  lineCode: z.string().min(1).max(20).trim(),
  name: z.string().min(2).max(200).trim(),
  description: z.string().max(500).trim().optional(),
  quantity: positiveDecimal("quantity"),
  uom: z.string().min(1).max(30).trim(),
  sortPosition: z.number().int().nonnegative().default(0),
});
export type RfqLineItemInputDtoType = z.infer<typeof RfqLineItemInputDto>;

const DocumentRequirementInputDto = z.object({
  documentType: z.string().min(1).max(100).trim(),
  audience: z.enum(["BUYER_PACKAGE", "VENDOR_SUBMISSION"]),
  isRequired: z.boolean().default(true),
  isTechnical: z.boolean().default(false),
  sortOrder: z.number().int().nonnegative().default(0),
});
export type DocumentRequirementInputDtoType = z.infer<
  typeof DocumentRequirementInputDto
>;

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
    currency: z
      .string()
      .length(3, "Currency must be a 3-letter ISO code")
      .default("INR"),
    deliveryLocation: z.string().max(200).trim().optional(),
    description: z.string().max(2000).trim().optional(),

    submissionDeadline: isoDate("Submission deadline").optional(),
    expectedDelivery: isoDate("Expected delivery date").optional(),

    allowQuotationRevisions: z.boolean().default(true),
    allowClarifications: z.boolean().default(true),
    isBlindBidding: z.boolean().default(false),
    isMultiRoundNegotiation: z.boolean().default(false),
    negotiationMaxRounds: z.number().int().min(1).max(10).optional(),
    requireTechnicalBid: z.boolean().default(false),
    technicalScoreWeight: z.number().int().min(0).max(100).default(40),
    commercialScoreWeight: z.number().int().min(0).max(100).default(60),
    maxBidRounds: z.number().int().min(1).max(10).optional(),
    leaderboardEnabled: z.boolean().default(true),
    commercialComparisonMode: z
      .enum(["GRAND_TOTAL", "LANDED_COST"])
      .default("GRAND_TOTAL"),

    rfqType: z.enum(["PUBLIC", "PRIVATE"]).default("PRIVATE"),
    vendorSelectionMode: z
      .enum(["OPEN", "SPECIFIC", "CATEGORY", "SEALED"])
      .default("SPECIFIC"),

    invitedVendorIds: z.array(cuidField("vendorId")).default([]),

    budgetAmount: z.coerce.number().min(0).max(1_000_000_000_000),

    timerDurationValue: z.number().int().positive().optional(),
    timerDurationUnit: z.enum(["HOURS", "DAYS"]).default("DAYS"),

    lineItems: z
      .array(RfqLineItemInputDto)
      .min(1, "Add at least one line item"),

    /// Optional attachments — uploaded via POST /api/uploads?entity=rfq first,
    /// then the returned URLs are passed here. Bulk-inserted in the same
    /// transaction as the RFQ.
    attachments: z
      .array(
        z.object({
          fileUrl: fileUrlField(),
          displayName: z.string().min(1).max(200),
          documentType: z.string().min(1).max(80),
          mimeType: z.string().max(100).optional(),
          fileSizeBytes: z.number().int().positive().optional(),
        }),
      )
      .max(10)
      .optional(),

    documentRequirements: z.array(DocumentRequirementInputDto).optional(),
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
  .refine((d) => !d.submissionDeadline || d.submissionDeadline > new Date(), {
    message: "Submission deadline must be in the future",
    path: ["submissionDeadline"],
  })
  .refine(
    (d) => !d.isMultiRoundNegotiation || d.negotiationMaxRounds !== undefined,
    {
      message:
        "negotiationMaxRounds is required when isMultiRoundNegotiation is true",
      path: ["negotiationMaxRounds"],
    },
  )
  .refine(
    (d) => {
      const rfqType = String(d.rfqType).toUpperCase();
      const mode = String(d.vendorSelectionMode).toUpperCase();
      if (rfqType === "PUBLIC") return mode === "OPEN";
      if (rfqType === "PRIVATE") return mode !== "OPEN";
      return true;
    },
    {
      message: "Invalid rfqType and vendorSelectionMode combination",
      path: ["vendorSelectionMode"],
    },
  )
  .refine(
    (d) => {
      const rfqType = String(d.rfqType).toUpperCase();
      const mode = String(d.vendorSelectionMode).toUpperCase();
      if (rfqType === "PUBLIC" && mode === "OPEN") return true;
      return d.invitedVendorIds.length >= 1;
    },
    {
      message: "Invite at least one vendor for private RFQs",
      path: ["invitedVendorIds"],
    },
  )
  .refine(
    (d) => d.technicalScoreWeight + d.commercialScoreWeight === 100,
    {
      message: "Technical and commercial score weights must sum to 100",
      path: ["commercialScoreWeight"],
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
    negotiationMaxRounds: z.number().int().min(1).max(10).nullable().optional(),
    requireTechnicalBid: z.boolean().optional(),
    technicalScoreWeight: z.number().int().min(0).max(100).optional(),
    commercialScoreWeight: z.number().int().min(0).max(100).optional(),
    commercialComparisonMode: z.enum(["GRAND_TOTAL", "LANDED_COST"]).optional(),
    maxBidRounds: z.number().int().min(1).max(10).nullable().optional(),
    leaderboardEnabled: z.boolean().optional(),
    rfqType: z.enum(["PUBLIC", "PRIVATE"]).optional(),
    vendorSelectionMode: z
      .enum(["OPEN", "SPECIFIC", "CATEGORY", "SEALED"])
      .optional(),
    invitedVendorIds: z.array(cuidField("vendorId")).optional(),
    budgetAmount: z.coerce.number().min(0).max(1_000_000_000_000).optional(),
    timerDurationValue: z.number().int().positive().optional(),
    timerDurationUnit: z.enum(["HOURS", "DAYS"]).optional(),
    lineItems: z.array(RfqLineItemInputDto).min(1).optional(),
    attachments: z
      .array(
        z.object({
          fileUrl: fileUrlField(),
          displayName: z.string().min(1).max(200),
          documentType: z.string().min(1).max(80),
          mimeType: z.string().max(100).optional(),
          fileSizeBytes: z.number().int().positive().optional(),
        }),
      )
      .max(10)
      .optional(),
    documentRequirements: z.array(DocumentRequirementInputDto).optional(),
  })
  .refine((d) => Object.values(d).some((v) => v !== undefined), {
    message: "At least one field must be provided",
  })
  .refine(
    (d) =>
      d.technicalScoreWeight == null ||
      d.commercialScoreWeight == null ||
      d.technicalScoreWeight + d.commercialScoreWeight === 100,
    {
      message: "Technical and commercial score weights must sum to 100",
      path: ["commercialScoreWeight"],
    },
  )
  .refine(
    (d) => {
      if (d.rfqType == null && d.vendorSelectionMode == null) return true;
      const rfqType = String(d.rfqType ?? "").toUpperCase();
      const mode = String(d.vendorSelectionMode ?? "").toUpperCase();
      if (rfqType === "PUBLIC") return !mode || mode === "OPEN";
      if (rfqType === "PRIVATE") return !mode || mode !== "OPEN";
      if (mode === "OPEN") return !rfqType || rfqType === "PUBLIC";
      return true;
    },
    {
      message: "Invalid rfqType and vendorSelectionMode combination",
      path: ["vendorSelectionMode"],
    },
  )
  .refine(
    (d) =>
      !d.submissionDeadline ||
      !d.expectedDelivery ||
      d.expectedDelivery > d.submissionDeadline,
    {
      message: "Expected delivery must be after the submission deadline",
      path: ["expectedDelivery"],
    },
  );
export type UpdateRfqDtoType = z.infer<typeof UpdateRfqDto>;

const RFQ_STATUS_VALUES = Object.values(RfqStatus) as [
  RfqStatus,
  ...RfqStatus[],
];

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
    ...r,
    fromDate: r.fromDate ? new Date(r.fromDate) : undefined,
    toDate: r.toDate
      ? new Date(new Date(r.toDate).setHours(23, 59, 59, 999))
      : undefined,
  }));
export type RfqListQueryDtoType = z.infer<typeof RfqListQueryDto>;

export const PublishRfqDto = z.object({}).strict();
export type PublishRfqDtoType = z.infer<typeof PublishRfqDto>;

export const ReopenBiddingDto = z.object({
  durationValue: z
    .number()
    .int()
    .positive("Duration must be a positive integer"),
  durationUnit: z.enum(["HOURS", "DAYS"], {
    message: "durationUnit must be HOURS or DAYS",
  }),
  reason: z.string().min(5).max(1000).trim().optional(),
  submissionDeadline: isoDate("Submission deadline").optional(),
  isBafoRound: z.boolean().default(false),
});
export type ReopenBiddingDtoType = z.infer<typeof ReopenBiddingDto>;

export const ReopenRfqDto = z.object({
  reason: z
    .string({ message: "Reason is required" })
    .min(5, "Reason must be at least 5 characters")
    .max(1000)
    .trim(),
});
export type ReopenRfqDtoType = z.infer<typeof ReopenRfqDto>;

export const AwardRfqDto = z.object({
  vendorId: cuidField("vendorId"),
  awardNotes: z.string().max(1000).trim().optional(),
});
export type AwardRfqDtoType = z.infer<typeof AwardRfqDto>;

export const CancelRfqDto = z.object({
  reason: z.string().max(500).trim().optional(),
});
export type CancelRfqDtoType = z.infer<typeof CancelRfqDto>;

export const InviteVendorDto = z.object({ vendorId: cuidField("vendorId") });
export type InviteVendorDtoType = z.infer<typeof InviteVendorDto>;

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
  fileUrl: fileUrlField(),
  fileSizeBytes: z.number().int().positive().optional(),
  mimeType: z.string().max(100).optional(),
});
export type AddRfqAttachmentDtoType = z.infer<typeof AddRfqAttachmentDto>;

// ─────────────────────────────────────────────────────────────────────────────

