import { z } from "zod";

export const SavePlanPriceDraftDto = z.object({
  planCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,39}$/),
  interval: z.enum(["MONTH", "YEAR"]),
  amountMinor: z.number().int().positive().max(2_147_483_647),
}).strict();

/** Direct catalog pricing managed by a platform administrator. A null amount retires this billing interval. */
export const ConfigurePlanPriceDto = z.object({
  planCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,39}$/),
  interval: z.enum(["MONTH", "YEAR"]),
  amountMinor: z.number().int().min(0).max(2_147_483_647).nullable(),
  connectToRazorpay: z.boolean(),
  razorpayPlanId: z.string().trim().max(128).regex(/^plan_[A-Za-z0-9_-]+$/).optional().nullable(),
}).strict().superRefine((value, context) => {
  if (value.amountMinor === 0 && value.connectToRazorpay) {
    context.addIssue({ code: "custom", path: ["connectToRazorpay"], message: "A ₹0 price cannot be connected to a Razorpay recurring plan." });
  }
  if (value.amountMinor == null && (value.connectToRazorpay || value.razorpayPlanId)) {
    context.addIssue({ code: "custom", path: ["amountMinor"], message: "Remove the interval price without provider settings." });
  }
  if (!value.connectToRazorpay && value.razorpayPlanId) {
    context.addIssue({ code: "custom", path: ["razorpayPlanId"], message: "A Razorpay Plan ID requires Razorpay connection to be enabled." });
  }
});

export const SubmitPlanPriceApprovalDto = z.object({
  reason: z.string().trim().min(10).max(500),
}).strict();

export const ReviewPlanPriceDto = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  reason: z.string().trim().min(10).max(500),
  approvalRef: z.string().trim().min(1).max(300).optional(),
}).strict().superRefine((value, context) => {
  if (value.decision === "APPROVE" && !value.approvalRef) {
    context.addIssue({ code: "custom", path: ["approvalRef"], message: "Approval reference is required to approve a price." });
  }
});

export const LinkPlanPriceProviderDto = z.object({
  razorpayPlanId: z.string().trim().max(128).regex(/^plan_[A-Za-z0-9_-]+$/),
  approvalRef: z.string().trim().min(1).max(300),
}).strict();

export const SyncRazorpayPlanDto = z.object({
  confirmation: z.string().trim(),
  approvalRef: z.string().trim().min(1).max(300),
}).strict();

export const PlanPriceIdParams = z.object({ priceId: z.string().uuid() }).strict();

export type SavePlanPriceDraftDtoType = z.infer<typeof SavePlanPriceDraftDto>;
export type ConfigurePlanPriceDtoType = z.infer<typeof ConfigurePlanPriceDto>;
export type SubmitPlanPriceApprovalDtoType = z.infer<typeof SubmitPlanPriceApprovalDto>;
export type ReviewPlanPriceDtoType = z.infer<typeof ReviewPlanPriceDto>;
export type LinkPlanPriceProviderDtoType = z.infer<typeof LinkPlanPriceProviderDto>;
export type SyncRazorpayPlanDtoType = z.infer<typeof SyncRazorpayPlanDto>;
