import { z } from "zod";

function toMinorUnits(value: string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

const positiveInrUnitPrice = z.union([z.string(), z.number()])
  .transform((value) => String(value))
  .refine((value) => /^\d+(?:\.\d{1,2})?$/.test(value), "Unit Price must be a positive INR amount with at most two decimal places")
  .refine((value) => (toMinorUnits(value) ?? 0n) > 0n, "Unit Price must be greater than zero")
  .refine((value) => (toMinorUnits(value) ?? 999999999999999999n) <= 999999999999999n, "Unit Price exceeds the supported INR amount");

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
  deliveryLocation: z.string().trim().min(3).max(1500).superRefine((value, ctx) => {
    const fields = Object.fromEntries(value.split("\n").map((line) => {
      const separator = line.indexOf(":");
      return separator < 0 ? ["", ""] : [line.slice(0, separator).trim(), line.slice(separator + 1).trim()];
    }).filter(([label]) => label));
    const required = ["Company / site", "Contact person", "Phone", "Street address", "City", "State", "PIN code"];
    if (!value.startsWith("Iravya delivery details\n")) {
      ctx.addIssue({ code: "custom", message: "Enter a complete delivery address using the Iravya delivery details format" });
      return;
    }
    for (const label of required) {
      if (!fields[label]) ctx.addIssue({ code: "custom", message: `${label} is required` });
    }
    const phoneDigits = String(fields.Phone ?? "").replace(/\D/g, "");
    if (fields.Phone && (phoneDigits.length < 7 || phoneDigits.length > 15 || !/^\+?[\d\s().-]+$/.test(fields.Phone))) {
      ctx.addIssue({ code: "custom", message: "Enter a valid phone number with 7 to 15 digits" });
    }
    if (fields["PIN code"] && !/^\d{6}$/.test(fields["PIN code"])) {
      ctx.addIssue({ code: "custom", message: "Enter a valid 6-digit PIN code" });
    }
  }),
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
const requestStatuses = ["DRAFT", "PENDING_APPROVAL", "CHANGES_REQUESTED", "REJECTED", "APPROVED", "DELIVERY_FAILED", "SENT_TO_RIPL", "RESPONSE_RECEIVED", "OFFER_SELECTED", "IN_PROGRESS", "COMPLETED"] as const;
export const RequestListQueryDto = z.object({ status: z.enum(requestStatuses).optional() });
export const PlatformRequestListQueryDto = z.object({
  status: z.enum(["APPROVED", "DELIVERY_FAILED", "SENT_TO_RIPL", "RESPONSE_RECEIVED", "OFFER_SELECTED", "IN_PROGRESS", "COMPLETED"]).optional(),
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
  search: z.string().trim().max(200).optional(),
});
export type PlatformRequestListQueryDtoType = z.infer<typeof PlatformRequestListQueryDto>;
export const ReviewRequestDto = z.object({
  decision: z.enum(["APPROVE", "REQUEST_CHANGES", "REJECT"]),
  note: z.string().trim().max(2000).optional().nullable(),
});

export const ConfigureSubscriptionDto = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED", "EXPIRED"]),
  tier: z.enum(["TRIAL", "UNIVERSAL"]),
  allowVendorNameVisibility: z.boolean().optional(),
  monthlyRequestLimit: z.number().int().positive().nullable().optional(),
  catalogIndustries: z.array(z.string().trim().min(1).max(100)).length(1),
  defaultIndustry: z.string().trim().max(100),
  startsAt: z.coerce.date().optional(),
  endsAt: z.coerce.date().nullable().optional(),
}).superRefine((value, ctx) => {
  if (value.allowVendorNameVisibility && value.tier === "TRIAL") {
    ctx.addIssue({ code: "custom", path: ["allowVendorNameVisibility"], message: "Vendor name visibility is available on paid subscriptions only" });
  }
  if ((value.tier === "TRIAL" || value.tier === "UNIVERSAL") && value.monthlyRequestLimit != null) {
    ctx.addIssue({ code: "custom", path: ["monthlyRequestLimit"], message: "This procurement policy has no monthly request limit" });
  }
});
export type ConfigureSubscriptionDtoType = z.infer<typeof ConfigureSubscriptionDto>;

export const PlatformSaveOffersDto = z.object({
  expectedUpdatedAt: z.coerce.date(),
  currency: z.string().trim().length(3).transform((value) => value.toUpperCase()).default("INR"),
  items: z.array(z.object({
    itemId: z.uuid(),
    productDetails: z.string().trim().min(1).max(10000),
    fulfillmentVendorId: z.uuid().optional().nullable(),
    vendorPurchaseUnitPrice: z.number().positive().max(9999999999999.99).refine((value) => Math.abs(value - Number(value.toFixed(2))) < 1e-8, "Vendor unit cost can have at most two decimal places").optional().nullable(),
    offers: z.array(z.object({
      tier: z.enum(["L1", "L2", "L3"]),
      unitPrice: positiveInrUnitPrice,
      vendorId: z.uuid().optional().nullable(),
      gstInclusive: z.boolean().optional(),
      sourceSourcingId: z.uuid().optional().nullable(),
    })).max(3),
  }).refine(({ offers }) => new Set(offers.map(({ tier }) => tier)).size === offers.length, "Each item can have only one price per tier")).min(1).max(100),
}).refine(({ items }) => new Set(items.map(({ itemId }) => itemId)).size === items.length, "Each requested item can only be included once");
export type PlatformSaveOffersDtoType = z.infer<typeof PlatformSaveOffersDto>;

export const PlatformAssignSourcingDto = z.object({
  vendorIds: z.array(z.uuid()).max(30),
}).superRefine(({ vendorIds }, ctx) => {
  if (new Set(vendorIds).size !== vendorIds.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["vendorIds"], message: "Remove duplicate vendors" });
  }
});
export type PlatformAssignSourcingDtoType = z.infer<typeof PlatformAssignSourcingDto>;
export const PlatformSourcingParamsDto = z.object({ id: z.uuid(), itemId: z.uuid() });
export const VendorQuoteIdParamDto = z.object({ id: z.uuid() });
export const VendorQuoteAttachmentParamDto = z.object({ id: z.uuid(), revisionId: z.uuid(), attachmentIndex: z.coerce.number().int().min(0).max(9) });

const catalogName = z.string().trim().min(2).max(100).refine((value) => !/[<>]/.test(value), "Use a plain catalog name");
const categoryName = z.string().trim().min(2).max(120).refine((value) => !/[<>]/.test(value), "Use a plain category name");
const procurementItemName = z.string().trim().min(2).max(200).refine((value) => !/[<>]/.test(value), "Use a plain item name");

export const PlatformCreateIndustryCatalogDto = z.object({ name: catalogName });
const queryBoolean = z.union([z.literal("true"), z.literal("false")]).transform((value) => value === "true").default(false);
export const PlatformCatalogListQueryDto = z.object({ includeArchived: queryBoolean });
export const PlatformCatalogStatusDto = z.object({ isActive: z.boolean() });
export const PlatformCatalogIdParamDto = z.object({ catalogId: z.uuid() });
export const PlatformCategoryIdParamDto = z.object({ categoryId: z.uuid() });
export const PlatformItemIdParamDto = z.object({ itemId: z.uuid() });
export const PlatformCreateProcurementCategoryDto = z.object({ name: categoryName });
export const PlatformCreateProcurementItemDto = z.object({ name: procurementItemName });
export const PlatformCatalogItemsQueryDto = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).optional(),
  includeArchived: queryBoolean,
});

export const VendorSubmitSourcingQuoteDto = z.object({
  unitPrice: z.number().positive().max(9999999999999.99),
  quantityOffered: z.number().positive().max(999999999.999),
  discountAmount: z.number().nonnegative().max(9999999999999.99).default(0),
  shippingAmount: z.number().nonnegative().max(9999999999999.99).default(0),
  currency: z.string().trim().length(3).transform((value) => value.toUpperCase()).default("INR"),
  productDetails: z.string().trim().min(1).max(10000),
  leadTimeDays: z.number().int().nonnegative().max(3650).optional().nullable(),
  deliveryDate: z.coerce.date().optional().nullable(),
  validUntil: z.coerce.date().optional().nullable(),
  vendorNote: z.string().trim().max(4000).optional().nullable(),
  attachments: z.array(attachment).max(10).default([]),
}).strict().superRefine((quote, ctx) => {
  if (quote.discountAmount > quote.unitPrice * quote.quantityOffered) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["discountAmount"], message: "Discount cannot exceed the quoted goods subtotal" });
  }
  if (quote.deliveryDate && quote.validUntil && quote.deliveryDate > quote.validUntil) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["deliveryDate"], message: "Delivery date must be on or before the quote validity date" });
  }
});
export type VendorSubmitSourcingQuoteDtoType = z.infer<typeof VendorSubmitSourcingQuoteDto>;
export const VendorDeclineProcurementItemDto = z.object({
  reason: z.string().trim().max(1000).optional().default(""),
});

export const SelectOfferDto = z.object({ tier: z.enum(["L1", "L2", "L3"]) });
export const PlatformRequestStatusDto = z.object({ status: z.enum(["IN_PROGRESS", "COMPLETED"]) });
export const ProcurementMessageDto = z.object({ message: z.string().trim().min(1).max(4000) });
export const OfferAttachmentQueryDto = z.object({ tier: z.enum(["L1", "L2", "L3"]) });
export const OfferAttachmentParamDto = z.object({ id: z.uuid(), attachmentId: z.uuid() });
