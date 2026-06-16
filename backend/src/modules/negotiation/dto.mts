import { z } from "zod";
import {
  fileUrlSchemaMessage,
  isAllowedFileUrl,
  optionalFileUrlField,
} from "@/utils/fileUrl.mts";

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

// NEGOTIATION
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
  attachmentUrl: optionalFileUrlField(),
});
export type SendNegotiationMessageDtoType = z.infer<
  typeof SendNegotiationMessageDto
>;

export const CloseNegotiationDto = z.object({
  outcome: z.enum(["ACCEPTED", "REJECTED", "CLOSED"], {
    message: "outcome must be ACCEPTED, REJECTED, or CLOSED",
  }),
  closingNote: z.string().max(500).trim().optional(),
});
export type CloseNegotiationDtoType = z.infer<typeof CloseNegotiationDto>;

// ─────────────────────────────────────────────────────────────────────────────

