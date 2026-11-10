import { z } from "zod";

export const BillingCheckoutOperationParams = z.object({
  operationId: z.string().uuid(),
}).strict();
export const BillingInvoiceParams = z.object({ invoiceId: z.string().uuid() }).strict();

export const CheckoutVerificationDto = z.object({
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/).max(80),
  razorpay_subscription_id: z.string().regex(/^sub_[A-Za-z0-9]+$/).max(80),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i),
}).strict();

export const BillingPaginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
}).strict();

export const PlanChangePreviewDto = z.object({
  planCode: z.string().trim().min(1).max(80),
  interval: z.enum(["MONTH", "YEAR"]),
}).strict();
export const PlanChangeRequestParams = z.object({ requestId: z.string().uuid() }).strict();

export const EmptyBillingActionDto = z.object({}).strict();

export type CheckoutVerificationDtoType = z.infer<typeof CheckoutVerificationDto>;
export type BillingPaginationQueryType = z.infer<typeof BillingPaginationQuery>;
export type PlanChangePreviewDtoType = z.infer<typeof PlanChangePreviewDto>;
