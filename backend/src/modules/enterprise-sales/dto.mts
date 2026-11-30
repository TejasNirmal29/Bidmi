import { z } from "zod";

export const CreateEnterpriseInquiryDto = z.object({
  idempotencyKey: z.uuid(),
  organization: z.string().trim().min(2).max(160),
  contactName: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  phone: z.string().trim().max(40).optional().transform((value) => value || undefined),
  selectedPlan: z.enum(["BASIC", "BUSINESS", "ENTERPRISE"]).default("ENTERPRISE"),
  interval: z.enum(["MONTH", "YEAR"]).default("MONTH"),
  message: z.string().trim().min(10).max(2000),
}).strict();

export const EnterpriseInquiryStatusDto = z.object({
  status: z.enum(["CONTACTED", "QUALIFIED", "CLOSED"]),
}).strict();

export const EnterpriseInquiryParamsDto = z.object({ id: z.uuid() });

export const EnterpriseInquiryListQueryDto = z.object({
  status: z.enum(["NEW", "CONTACTED", "QUALIFIED", "CLOSED"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.uuid().optional(),
});
