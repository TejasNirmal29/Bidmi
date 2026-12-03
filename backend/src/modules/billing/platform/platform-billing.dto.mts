import { z } from "zod";

export const PlatformBillingListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  search: z.string().trim().max(120).optional(),
  status: z.string().trim().max(48).optional(),
}).strict();

export const PlatformBillingReconciliationDto = z.object({
  reason: z.string().trim().min(10).max(500),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();
export const RazorpayTestControlDto = z.object({
  confirmation: z.string().trim().min(1).max(80),
}).strict();

export const PlatformBillingSubscriptionParams = z.object({ subscriptionId: z.string().uuid() }).strict();
export const PlatformBillingOperationParams = z.object({ operationId: z.string().uuid() }).strict();
export const PlatformBillingInvoiceParams = z.object({ invoiceId: z.string().uuid() }).strict();
export const PlanChangeRequestParams = z.object({ requestId: z.string().uuid() }).strict();
export const InvoiceReconciliationJobParams = z.object({ jobId: z.string().uuid() }).strict();
export const InvoiceReconciliationRetryDto = z.object({ reason: z.string().trim().min(10).max(500) }).strict();
export const PlatformBillingWebhookParams = z.object({ eventId: z.string().uuid() }).strict();
export const PlatformBillingWebhookReplayDto = z.object({ reason: z.string().trim().min(10).max(500) }).strict();
export const PlanChangeDecisionDto = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  reason: z.string().trim().min(10).max(500),
}).strict();
export const PlatformTrialRecoveryDto = z.object({ reason: z.string().trim().min(10).max(500) }).strict();
export const PlatformTrialRecoveryParams = z.object({ organizationId: z.string().uuid() }).strict();

export type PlatformBillingListQueryType = z.infer<typeof PlatformBillingListQuery>;
export type PlatformBillingReconciliationDtoType = z.infer<typeof PlatformBillingReconciliationDto>;
