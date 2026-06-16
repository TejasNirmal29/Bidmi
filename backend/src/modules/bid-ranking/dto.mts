import { z } from "zod";
import { VENDOR_EVALUATION_STATUS } from "@/modules/shared/lib/evaluation-scoring.mts";

const cuidField = (label: string) => z.cuid(`Invalid ${label} format`);
const positiveDecimal = (label: string) =>
  z.number({ message: `${label} must be a number` }).positive(`${label} must be greater than 0`);
const scoreField = (label: string) =>
  z.number({ message: `${label} must be a number` }).min(0).max(100);

export { RfqIdParamDto } from "@/modules/shared/dto/params.dto.mts";
export type { RfqIdParamDtoType } from "@/modules/shared/dto/params.dto.mts";

export const VendorIdParamDto = z.object({
  rfqId: cuidField("rfqId"),
  vendorId: cuidField("vendorId"),
});
export type VendorIdParamDtoType = z.infer<typeof VendorIdParamDto>;

const evaluationStatusSchema = z.enum([
  VENDOR_EVALUATION_STATUS.UNDER_EVALUATION,
  VENDOR_EVALUATION_STATUS.QUALIFIED,
  VENDOR_EVALUATION_STATUS.RANKED,
  VENDOR_EVALUATION_STATUS.AWARD_RECOMMENDED,
  VENDOR_EVALUATION_STATUS.AWARDED,
  VENDOR_EVALUATION_STATUS.REJECTED,
  VENDOR_EVALUATION_STATUS.DISQUALIFIED,
  VENDOR_EVALUATION_STATUS.NOT_SELECTED,
]);

const BidRankingEntryDto = z.object({
  vendorId: cuidField("vendorId"),
  rankLabel: z.string().min(1).max(10).trim(),
  rankPosition: z.number().int().positive().optional(),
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

const EvaluatedRankingEntryDto = BidRankingEntryDto.extend({
  technicalScore: scoreField("Technical score"),
  commercialScore: scoreField("Commercial score"),
  totalScore: scoreField("Total score"),
  status: evaluationStatusSchema,
  buyerRemarks: z.string().max(1000).trim().optional(),
  rejectionReason: z.string().max(1000).trim().optional(),
  disqualifyReason: z.string().max(1000).trim().optional(),
  overrideReason: z.string().max(1000).trim().optional(),
  isOverridden: z.boolean().optional(),
});

export const UpsertEvaluatedRankingsDto = z.object({
  rankings: z.array(EvaluatedRankingEntryDto).min(1),
});
export type UpsertEvaluatedRankingsDtoType = z.infer<
  typeof UpsertEvaluatedRankingsDto
>;

export const UpdateVendorScoresDto = z.object({
  technicalScore: scoreField("Technical score").optional(),
  commercialScore: scoreField("Commercial score").optional(),
  buyerRemarks: z.string().max(1000).trim().optional(),
});
export type UpdateVendorScoresDtoType = z.infer<typeof UpdateVendorScoresDto>;

export const RejectVendorDto = z.object({
  reason: z.string().min(1, "Rejection reason is required").max(1000).trim(),
  buyerRemarks: z.string().max(1000).trim().optional(),
});
export type RejectVendorDtoType = z.infer<typeof RejectVendorDto>;

export const DisqualifyVendorDto = z.object({
  reason: z.string().min(1, "Disqualification reason is required").max(1000).trim(),
  buyerRemarks: z.string().max(1000).trim().optional(),
});
export type DisqualifyVendorDtoType = z.infer<typeof DisqualifyVendorDto>;

export const OverrideRankDto = z.object({
  rankPosition: z.number().int().positive(),
  overrideReason: z
    .string()
    .min(1, "Business justification is required")
    .max(1000)
    .trim(),
});
export type OverrideRankDtoType = z.infer<typeof OverrideRankDto>;

export const ApproveRankingsDto = z.object({
  notes: z.string().max(1000).trim().optional(),
});
export type ApproveRankingsDtoType = z.infer<typeof ApproveRankingsDto>;

export const PublishRankingsDto = z.object({
  notifyVendors: z.boolean().optional().default(true),
});
export type PublishRankingsDtoType = z.infer<typeof PublishRankingsDto>;
