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
  RfqIdParamDto,
  RfqAndIdParamDto,
} from "@/modules/shared/dto/params.dto.mts";
export type {
  RfqIdParamDtoType,
  RfqAndIdParamDtoType,
} from "@/modules/shared/dto/params.dto.mts";

// CLARIFICATION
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

