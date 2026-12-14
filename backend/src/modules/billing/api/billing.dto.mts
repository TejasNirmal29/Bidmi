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
export const AbandonCheckoutDto = z.object({
  razorpaySubscriptionId: z.string().regex(/^sub_[A-Za-z0-9]+$/).max(80),
}).strict();

export const BillingPaginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
}).strict();

export const PlanChangePreviewDto = z.object({
  planCode: z.string().trim().min(1).max(80),
  interval: z.enum(["MONTH", "YEAR"]),
}).strict();
export const PlanChangeRequestDto = PlanChangePreviewDto.extend({ timing: z.enum(["now", "cycle_end"]).optional() }).strict();
export const PlanChangeRequestParams = z.object({ requestId: z.string().uuid() }).strict();
export const UpgradeOperationParams = z.object({ operationId: z.string().uuid() }).strict();
export const BuyerUpgradeDemoQuoteDto = PlanChangePreviewDto.extend({}).strict();
export const BuyerUpgradeDemoConsentDto = z.object({
  quoteId: z.string().uuid(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/i),
  acknowledgmentVersion: z.literal("upgrade-demo-ack-v1"),
}).strict();
// Idempotency is carried in the Idempotency-Key header, as used by the controller.
export const SyntheticUpgradeQuoteDto = z.object({ destinationPlanCode: z.enum(["BUSINESS", "ENTERPRISE"]) }).strict();
export const SyntheticUpgradeConsentDto = z.object({
  quoteId: z.string().uuid(),
  quoteFingerprint: z.string().regex(/^[a-f0-9]{64}$/i),
  consentVersion: z.literal("synthetic-upgrade-consent-v1"),
}).strict();
export const SyntheticUpgradeExecuteDto = z.object({
  quoteId: z.string().uuid(),
  quoteFingerprint: z.string().regex(/^[a-f0-9]{64}$/i),
}).strict();
export const RazorpayAdapterMockUpgradeQuoteDto = z.object({
  destinationPlanCode: z.enum(["BASIC", "BUSINESS", "ENTERPRISE"]),
  destinationInterval: z.enum(["MONTH", "YEAR"]).optional(),
}).strict();
export const RazorpayAdapterMockUpgradeConsentDto = z.object({
  quoteId: z.string().uuid(),
  quoteFingerprint: z.string().regex(/^[a-f0-9]{64}$/i),
}).strict();
export const RazorpayAdapterMockUpgradeExecuteDto = RazorpayAdapterMockUpgradeConsentDto;
export const RazorpayAdapterMockAuthorizationDto = z.object({
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/).max(80),
  razorpay_subscription_id: z.string().regex(/^sub_[A-Za-z0-9]+$/).max(80),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i),
}).strict();
export const RazorpayAdapterMockPaymentDto = z.object({
  razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9]+$/).max(80),
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/).max(80),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i),
}).strict();

export const EmptyBillingActionDto = z.object({}).strict().optional().default({});
export const ReconcileSubscriptionDto = z.object({
  providerSubscriptionId: z.string().regex(/^sub_[A-Za-z0-9]+$/),
  razorpayPaymentId: z.string().regex(/^pay_[A-Za-z0-9]+$/),
});

export type CheckoutVerificationDtoType = z.infer<typeof CheckoutVerificationDto>;
export type AbandonCheckoutDtoType = z.infer<typeof AbandonCheckoutDto>;
export type BillingPaginationQueryType = z.infer<typeof BillingPaginationQuery>;
export type PlanChangePreviewDtoType = z.infer<typeof PlanChangePreviewDto>;
