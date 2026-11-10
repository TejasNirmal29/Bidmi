import { z } from "zod";
import { PurchaseOrderStatus } from "@prisma/client";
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
/** Keep JSON null as null. z.coerce.date(null) becomes 1970-01-01. */
const optionalNullableIsoDate = (label: string) =>
  z
    .union([
      z.null(),
      z.coerce.date({ message: `${label} must be a valid ISO date` }),
    ])
    .optional();

export {
  IdParamDto,
  RfqIdParamDto,
} from "@/modules/shared/dto/params.dto.mts";
export type {
  IdParamDtoType,
  RfqIdParamDtoType,
} from "@/modules/shared/dto/params.dto.mts";

export const PoAndDocIdParamDto = z.object({
  id: uuidField("id"),
  docId: uuidField("docId"),
});
export type PoAndDocIdParamDtoType = z.infer<typeof PoAndDocIdParamDto>;

// PURCHASE ORDER
// ─────────────────────────────────────────────────────────────────────────────

const optionalText = (max: number) =>
  z.string().max(max).trim().optional().nullable();

export const PoAddressDto = z.object({
  billingCompanyName: optionalText(200),
  billingContactName: optionalText(120),
  billingPhone: optionalText(30),
  billingAddress: optionalText(500),
  billingCity: optionalText(100),
  billingState: optionalText(100),
  billingPincode: optionalText(12),
  billingGstNumber: optionalText(15),
  shippingSameAsBilling: z.boolean().optional(),
  shippingCompanyName: optionalText(200),
  shippingContactName: optionalText(120),
  shippingPhone: optionalText(30),
  shippingAddress: optionalText(500),
  shippingCity: optionalText(100),
  shippingState: optionalText(100),
  shippingPincode: optionalText(12),
  shippingGstNumber: optionalText(15),
});
export type PoAddressDtoType = z.infer<typeof PoAddressDto>;

export const GeneratePurchaseOrderDto = PoAddressDto.extend({
  paymentTerms: z.string().max(200).trim().optional(),
  deliveryTerms: z.string().max(200).trim().optional(),
  termsAndConditions: z.string().max(12000).trim().optional(),
  internalNotes: z.string().max(1000).trim().optional(),
  expectedDeliveryDate: isoDate("Expected delivery date").optional(),
  validUntil: isoDate("Validity date").optional(),
});
export type GeneratePurchaseOrderDtoType = z.infer<
  typeof GeneratePurchaseOrderDto
>;

export const UpdatePurchaseOrderDto = GeneratePurchaseOrderDto.extend({
  expectedDeliveryDate: optionalNullableIsoDate("Expected delivery date"),
  validUntil: optionalNullableIsoDate("Validity date"),
  lineItems: z
    .array(
      z.object({
        id: z.string().optional(),
        rfqLineItemId: z.string().optional().nullable(),
        itemName: z.string().min(1).max(255).trim(),
        quantity: z.number().positive(),
        uom: z.string().min(1).max(40).trim(),
        unitPrice: nonNegativeDecimal("Unit price"),
        gstPercent: nonNegativeDecimal("GST %"),
        discountPercent: nonNegativeDecimal("Discount %").optional(),
        warrantyMonths: z.number().int().nonnegative().optional().nullable(),
      }),
    )
    .optional(),
});
export type UpdatePurchaseOrderDtoType = z.infer<typeof UpdatePurchaseOrderDto>;

export const PoBudgetActionDto = z.object({
  deduct: z.boolean().optional(),
  budgetLineId: z.uuid().optional(),
  amount: z.coerce.number().positive().optional(),
  note: z.string().max(500).trim().optional(),
  acknowledgeOverBudget: z.boolean().optional(),
  department: z.string().trim().max(100).optional(),
  category: z.string().trim().max(100).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: z.coerce.number().int().min(0).max(12).optional(),
});
export type PoBudgetActionDtoType = z.infer<typeof PoBudgetActionDto>;

export const IssuePurchaseOrderDto = z.object({
  confirm: z.literal(true, {
    message: "Confirm send to vendor before issuing the purchase order",
  }),
  budget: PoBudgetActionDto.optional(),
});
export type IssuePurchaseOrderDtoType = z.infer<typeof IssuePurchaseOrderDto>;

export const RejectPurchaseOrderDto = z.object({
  reason: z.string().min(3).max(500).trim(),
});
export type RejectPurchaseOrderDtoType = z.infer<typeof RejectPurchaseOrderDto>;

export const AmendPurchaseOrderDto = z.object({
  reason: z.string().min(3).max(500).trim(),
});
export type AmendPurchaseOrderDtoType = z.infer<typeof AmendPurchaseOrderDto>;

export const AcknowledgePurchaseOrderDto = z.object({
  note: z.string().max(500).trim().optional(),
});
export type AcknowledgePurchaseOrderDtoType = z.infer<
  typeof AcknowledgePurchaseOrderDto
>;

export const MarkDeliveredDto = z.object({
  note: z.string().max(500).trim().optional(),
  budget: z
    .object({
      finalizeSpend: z.boolean().optional(),
      note: z.string().max(500).trim().optional(),
    })
    .optional(),
});
export type MarkDeliveredDtoType = z.infer<typeof MarkDeliveredDto>;

export const AddPoDocumentDto = z.object({
  documentType: z.string().min(1).max(100).trim(),
  displayName: z.string().min(1).max(255).trim(),
  fileUrl: fileUrlField(),
  fileSizeBytes: z.number().int().positive().optional(),
  mimeType: z.string().max(100).optional(),
  sendToVendor: z.boolean().optional(),
});
export type AddPoDocumentDtoType = z.infer<typeof AddPoDocumentDto>;

export const UpdatePoDocumentDto = z.object({
  sendToVendor: z.boolean(),
});
export type UpdatePoDocumentDtoType = z.infer<typeof UpdatePoDocumentDto>;

const PO_STATUS_VALUES = Object.values(PurchaseOrderStatus) as [
  PurchaseOrderStatus,
  ...PurchaseOrderStatus[],
];

export const ListPurchaseOrdersQueryDto = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  origin: z.enum(["LIVE", "LEGACY", "IRAVYA"]).optional(),
  status: z.enum(PO_STATUS_VALUES).optional(),
});
export type ListPurchaseOrdersQueryDtoType = z.infer<
  typeof ListPurchaseOrdersQueryDto
>;

export const ListVendorPurchaseOrdersQueryDto = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  origin: z.enum(["LIVE", "LEGACY", "IRAVYA"]).optional(),
});
export type ListVendorPurchaseOrdersQueryDtoType = z.infer<
  typeof ListVendorPurchaseOrdersQueryDto
>;

export const CreateLegacyPurchaseOrderDto = PoAddressDto.extend({
  vendorId: uuidField("vendorId"),
  poCode: z.string().trim().min(1).max(40).optional(),
  subtotalAmount: nonNegativeDecimal("Subtotal").optional(),
  totalGstAmount: nonNegativeDecimal("GST amount").optional(),
  netPayableAmount: positiveDecimal("Amount"),
  paymentTerms: z.string().max(200).trim().optional(),
  deliveryTerms: z.string().max(200).trim().optional(),
  termsAndConditions: z.string().max(12000).trim().optional(),
  internalNotes: z.string().max(1000).trim().optional(),
  issuedAt: isoDate("Issue date").optional(),
  expectedDeliveryDate: isoDate("Expected delivery date").optional(),
  fileUrl: fileUrlField(),
  displayName: z.string().min(1).max(255).trim(),
  fileSizeBytes: z.number().int().positive().optional(),
  mimeType: z.string().max(100).optional(),
});
export type CreateLegacyPurchaseOrderDtoType = z.infer<
  typeof CreateLegacyPurchaseOrderDto
>;

export const PoBudgetPreviewQueryDto = z.object({
  amount: z.coerce.number().positive().optional(),
  budgetLineId: z.uuid().optional(),
  department: z.string().trim().max(100).optional(),
  category: z.string().trim().max(100).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: z.coerce.number().int().min(0).max(12).optional(),
});
export type PoBudgetPreviewQueryDtoType = z.infer<typeof PoBudgetPreviewQueryDto>;

// ─────────────────────────────────────────────────────────────────────────────

