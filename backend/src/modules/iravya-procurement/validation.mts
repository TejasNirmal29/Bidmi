import { z } from "zod";

const attachment = z.object({
  displayName: z.string().trim().min(1).max(200),
  fileUrl: z.string().regex(/^\/uploads\/[\w./-]+$/),
  mimeType: z.string().max(100).optional().nullable(),
  fileSizeBytes: z.number().int().positive().optional().nullable(),
});

const item = z.object({
  category: z.string().trim().min(1).max(150),
  itemName: z.string().trim().min(1).max(200),
  quantity: z.coerce.number().positive().max(100000000),
  unit: z.string().trim().min(1).max(30),
  specification: z.string().trim().max(10000).optional().nullable(),
});

export const CreateRequestDto = z.object({
  title: z.string().trim().min(3).max(200),
  industry: z.string().trim().min(1).max(100),
  description: z.string().trim().max(10000).optional().nullable(),
  deliveryLocation: z.string().trim().min(3).max(1500),
  requiredBy: z.coerce.date().optional().nullable(),
  urgency: z.enum(["STANDARD", "URGENT"]).default("STANDARD"),
  items: z.array(item).min(1).max(100),
  attachments: z.array(attachment).max(10).default([]),
  submit: z.boolean().default(false),
});
export type CreateRequestDtoType = z.infer<typeof CreateRequestDto>;

export const UpdateRequestDto = CreateRequestDto.omit({ submit: true }).partial()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one field");
export type UpdateRequestDtoType = z.infer<typeof UpdateRequestDto>;

export const IdParamDto = z.object({ id: z.uuid() });
export const RiplAttachmentParamDto = z.object({ id: z.uuid(), attachmentId: z.uuid() });
export const ReviewRequestDto = z.object({
  decision: z.enum(["APPROVE", "REQUEST_CHANGES", "REJECT"]),
  note: z.string().trim().max(2000).optional().nullable(),
});

export const ConfigureSubscriptionDto = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED", "EXPIRED"]),
  tier: z.enum(["TRIAL", "SILVER", "GOLD", "PLATINUM"]),
  monthlyRequestLimit: z.number().int().positive().nullable().optional(),
  catalogIndustries: z.array(z.string().trim().min(1).max(100)).length(1),
  defaultIndustry: z.string().trim().max(100),
  startsAt: z.coerce.date().optional(),
  endsAt: z.coerce.date().nullable().optional(),
});
export type ConfigureSubscriptionDtoType = z.infer<typeof ConfigureSubscriptionDto>;

export const ReceiveOffersDto = z.object({
  offers: z.array(z.object({
    tier: z.enum(["L1", "L2", "L3"]),
    publicName: z.string().trim().min(1).max(100).optional(),
    price: z.number().nonnegative(),
    currency: z.string().length(3).default("INR"),
    description: z.string().trim().max(10000).optional(),
    // Accept the previous Racca payload during rolling local/deployment updates.
    serviceDetails: z.string().trim().max(10000).optional(),
    followUpDetails: z.string().trim().max(5000).optional(),
    validUntil: z.iso.datetime().optional(),
    proposalUrl: z.string().max(1000).optional(),
    attachmentIds: z.array(z.uuid()).max(5).default([]),
  })).max(3),
}).refine(({ offers }) => new Set(offers.map(({ tier }) => tier)).size === offers.length, "Each offer tier can only appear once");
export type ReceiveOffersDtoType = z.infer<typeof ReceiveOffersDto>;

export const SelectOfferDto = z.object({ tier: z.enum(["L1", "L2", "L3"]) });
export const RiplStatusDto = z.object({ status: z.enum(["IN_PROGRESS", "COMPLETED"]) });
export const ProcurementMessageDto = z.object({ message: z.string().trim().min(1).max(4000) });
export const RiplOfferAttachmentQueryDto = z.object({ tier: z.enum(["L1", "L2", "L3"]) });
export const OfferAttachmentParamDto = z.object({ id: z.uuid(), attachmentId: z.uuid() });
