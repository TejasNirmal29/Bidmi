import { z } from "zod";
import { RfqStatus } from "@prisma/client";
import { fileUrlSchemaMessage, isAllowedFileUrl } from "@/utils/fileUrl.mts";

const uuidField = (label: string) => z.uuid(`Invalid ${label} format`);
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
    termsAndConditions: z.string().max(20000).optional(),

    submissionDeadline: isoDate("Submission deadline").optional(),
    expectedDelivery: isoDate("Expected delivery date").optional(),

    allowQuotationRevisions: z.boolean().default(true),
    isBlindBidding: z.boolean().default(false),
    allowNegotiations: z.boolean().default(true),
    isMultiRoundNegotiation: z.boolean().default(false),
    negotiationMaxRounds: z.number().int().min(2).max(10).nullable().optional().transform((v) => v ?? undefined),
    leaderboardEnabled: z.boolean().default(true),
    leaderboardShowRank: z.boolean().default(true),
    leaderboardShowNames: z.boolean().default(false),
    leaderboardShowPrices: z.boolean().default(true),
    leaderboardOwnRankOnly: z.boolean().default(false),
    commercialComparisonMode: z
      .enum([
        // Kept for backward compatibility:
        // - GRAND_TOTAL: Incl. GST + Freight
        // - LANDED_COST: Ex-GST + Freight
        "GRAND_TOTAL",
        "LANDED_COST",
        // New options:
        "EX_GST_EXCLUDING_FREIGHT",
        "INCL_GST_EXCLUDING_FREIGHT",
      ])
      .default("GRAND_TOTAL"),

    rfqType: z.enum(["PUBLIC", "PRIVATE"]).default("PRIVATE"),
    vendorSelectionMode: z
      .enum(["OPEN", "SPECIFIC", "CATEGORY", "SEALED"])
      .default("SPECIFIC"),

    invitedVendorIds: z.array(uuidField("vendorId")).default([]),

    budgetAmount: z.coerce.number().min(0).max(1_000_000_000_000),

    timerDurationValue: z.number().int().positive().optional(),
    timerDurationUnit: z.enum(["MINUTES", "HOURS", "DAYS"]).default("DAYS"),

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
    (d) =>
      d.allowNegotiations === false ||
      !d.isMultiRoundNegotiation ||
      d.negotiationMaxRounds !== undefined,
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
  .superRefine((d, ctx) => {
    if (d.leaderboardEnabled === false) return;
    const ownRankOnly = d.leaderboardOwnRankOnly === true;
    if (ownRankOnly) {
      const showRank = d.leaderboardShowRank !== false;
      const showPrices = d.leaderboardShowPrices !== false;
      if (!showRank && !showPrices) {
        ctx.addIssue({
          code: "custom",
          message:
            "When using own rank only, enable show rank and/or show quoted price",
          path: ["leaderboardShowRank"],
        });
      }
      return;
    }
    const hasBoardColumn =
      d.leaderboardShowRank !== false ||
      d.leaderboardShowNames === true ||
      d.leaderboardShowPrices !== false;
    if (!hasBoardColumn) {
      ctx.addIssue({
        code: "custom",
        message:
          "When the leaderboard is active, select at least one of ranks, vendor names, or prices — or choose own rank only",
        path: ["leaderboardShowRank"],
      });
    }
  });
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
    termsAndConditions: z.string().max(20000).nullable().optional(),
    submissionDeadline: isoDate("Submission deadline").optional(),
    expectedDelivery: isoDate("Expected delivery date").nullable().optional(),
    allowQuotationRevisions: z.boolean().optional(),
    isBlindBidding: z.boolean().optional(),
    allowNegotiations: z.boolean().optional(),
    isMultiRoundNegotiation: z.boolean().optional(),
    negotiationMaxRounds: z.number().int().min(2).max(10).nullable().optional(),
    commercialComparisonMode: z
      .enum([
        // Backward compatible values:
        "GRAND_TOTAL",
        "LANDED_COST",
        // New options:
        "EX_GST_EXCLUDING_FREIGHT",
        "INCL_GST_EXCLUDING_FREIGHT",
      ])
      .optional(),
    leaderboardEnabled: z.boolean().optional(),
    leaderboardShowRank: z.boolean().optional(),
    leaderboardShowNames: z.boolean().optional(),
    leaderboardShowPrices: z.boolean().optional(),
    leaderboardOwnRankOnly: z.boolean().optional(),
    rfqType: z.enum(["PUBLIC", "PRIVATE"]).optional(),
    vendorSelectionMode: z
      .enum(["OPEN", "SPECIFIC", "CATEGORY", "SEALED"])
      .optional(),
    invitedVendorIds: z.array(uuidField("vendorId")).optional(),
    budgetAmount: z.coerce.number().min(0).max(1_000_000_000_000).optional(),
    timerDurationValue: z.number().int().positive().optional(),
    timerDurationUnit: z.enum(["MINUTES", "HOURS", "DAYS"]).optional(),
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
  )
  .superRefine((d, ctx) => {
    if (d.leaderboardEnabled !== true) return;
    const ownRankOnly = d.leaderboardOwnRankOnly === true;
    if (ownRankOnly) return;
    const showRank = d.leaderboardShowRank !== false;
    const showNames = d.leaderboardShowNames === true;
    const showPrices = d.leaderboardShowPrices !== false;
    if (!showRank && !showNames && !showPrices) {
      ctx.addIssue({
        code: "custom",
        message:
          "When the leaderboard is active, select at least one of ranks, vendor names, or prices — or choose own rank only",
        path: ["leaderboardShowRank"],
      });
    }
  });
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

export const ReopenRfqDto = z.object({
  reason: z
    .string({ message: "Reason is required" })
    .min(5, "Reason must be at least 5 characters")
    .max(1000)
    .trim(),
  submissionDeadline: isoDate("Submission deadline")
    .refine((d) => d > new Date(), {
      message: "New submission deadline must be in the future",
    })
    .optional(),
});
export type ReopenRfqDtoType = z.infer<typeof ReopenRfqDto>;

export const AwardRfqDto = z.object({
  vendorId: uuidField("vendorId"),
  awardNotes: z.string().max(1000).trim().optional(),
});
export type AwardRfqDtoType = z.infer<typeof AwardRfqDto>;

export const CancelRfqDto = z.object({
  reason: z.string().max(500).trim().optional(),
});
export type CancelRfqDtoType = z.infer<typeof CancelRfqDto>;

export const InviteVendorDto = z.object({ vendorId: uuidField("vendorId") });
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

