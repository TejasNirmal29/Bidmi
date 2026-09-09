import { z } from "zod";
import { OrganizationStatus } from "@prisma/client";
import { StrongPasswordSchema } from "@/modules/auth/dto/reset-password.dto.mts";

const planCodeSchema = z
  .string()
  .min(2)
  .max(40)
  .regex(
    /^[A-Z][A-Z0-9_]*$/,
    "Code must be UPPER_SNAKE (e.g. BASIC, PRO_PLUS)",
  )
  .trim();

const supportTierSchema = z
  .enum(["48h", "24h", "8x5", "custom"])
  .optional()
  .nullable();

const phoneSchema = z
  .string()
  .regex(/^[6-9]\d{9}$/, "Must be a valid 10-digit Indian mobile");

const planFeatureFields = {
  featureVendorPortal: z.boolean().optional(),
  featureRfq: z.boolean().optional(),
  featureBidSubmission: z.boolean().optional(),
  featureNegotiations: z.boolean().optional(),
  featureBudget: z.boolean().optional(),
  featurePurchaseOrders: z.boolean().optional(),
  featureApprovalWorkflow: z.boolean().optional(),
  featureAdvancedAnalytics: z.boolean().optional(),
  featureEmailNotifications: z.boolean().optional(),
  featureReminders: z.boolean().optional(),
  featureAuditLogs: z.boolean().optional(),
  featureRbac: z.boolean().optional(),
  featureMfa: z.boolean().optional(),
  featureWhiteLabel: z.boolean().optional(),
};

const planLimitFields = {
  maxVendors: z.number().int().positive().nullable().optional(),
  maxSuperAdmins: z.number().int().positive().nullable().optional(),
  maxEmployees: z.number().int().positive().nullable().optional(),
  storageMb: z.number().int().positive().nullable().optional(),
  isActive: z.boolean().optional(),
  description: z.string().max(500).trim().optional().nullable(),
  supportTier: supportTierSchema,
  sortOrder: z.number().int().min(0).optional(),
};

export const CreatePlanDto = z.object({
  code: planCodeSchema,
  name: z.string().min(2).max(80).trim(),
  ...planLimitFields,
  ...planFeatureFields,
  featureVendorPortal: z.boolean().optional().default(true),
  featureRfq: z.boolean().optional().default(true),
  featureBidSubmission: z.boolean().optional().default(true),
  featureNegotiations: z.boolean().optional().default(true),
  featureBudget: z.boolean().optional().default(true),
  featurePurchaseOrders: z.boolean().optional().default(false),
  featureApprovalWorkflow: z.boolean().optional().default(true),
  featureAdvancedAnalytics: z.boolean().optional().default(true),
  featureEmailNotifications: z.boolean().optional().default(true),
  featureReminders: z.boolean().optional().default(true),
  featureAuditLogs: z.boolean().optional().default(true),
  featureRbac: z.boolean().optional().default(true),
  featureMfa: z.boolean().optional().default(true),
  featureWhiteLabel: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.number().int().min(0).optional().default(0),
});
export type CreatePlanDtoType = z.infer<typeof CreatePlanDto>;

export const UpdatePlanDto = z
  .object({
    name: z.string().min(2).max(80).trim().optional(),
    ...planLimitFields,
    ...planFeatureFields,
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one field required",
  });
export type UpdatePlanDtoType = z.infer<typeof UpdatePlanDto>;

export const CreateOrganizationDto = z.object({
  name: z.string().min(2).max(120).trim(),
  slug: z
    .string()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase kebab-case")
    .trim(),
  planCode: planCodeSchema,
  status: z
    .nativeEnum(OrganizationStatus)
    .optional()
    .default(OrganizationStatus.ACTIVE),
  adminName: z.string().min(2).max(100).trim(),
  adminEmail: z.email().toLowerCase().trim(),
  adminPassword: StrongPasswordSchema,
  adminPhone: phoneSchema.optional(),
});
export type CreateOrganizationDtoType = z.infer<typeof CreateOrganizationDto>;

export const UpdateOrganizationDto = z
  .object({
    name: z.string().min(2).max(120).trim().optional(),
    status: z.nativeEnum(OrganizationStatus).optional(),
    planCode: planCodeSchema.optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one field required",
  });
export type UpdateOrganizationDtoType = z.infer<typeof UpdateOrganizationDto>;

export const ListOrganizationsQueryDto = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
  /** When true, include soft-deleted orgs (platform SA only). */
  includeDeleted: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .default(false)
    .transform((v) => v === true || v === "true"),
});
export type ListOrganizationsQueryDtoType = z.infer<
  typeof ListOrganizationsQueryDto
>;

export const SoftDeleteOrganizationDto = z.object({
  reason: z.string().max(500).trim().optional(),
});
export type SoftDeleteOrganizationDtoType = z.infer<
  typeof SoftDeleteOrganizationDto
>;

export const IdParamDto = z.object({ id: z.uuid() });

export const PlanCodeParamDto = z.object({
  code: planCodeSchema,
});

export const AssignPlanDto = z.object({
  planCode: planCodeSchema,
});

export const CreatePlatformOperatorDto = z.object({
  name: z.string().min(2).max(100).trim(),
  email: z.email().toLowerCase().trim(),
  phone: phoneSchema.optional(),
  password: StrongPasswordSchema,
});
export type CreatePlatformOperatorDtoType = z.infer<
  typeof CreatePlatformOperatorDto
>;

export const UpdatePlatformOperatorDto = z
  .object({
    name: z.string().min(2).max(100).trim().optional(),
    phone: phoneSchema.optional().nullable(),
    password: StrongPasswordSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one field required",
  });
export type UpdatePlatformOperatorDtoType = z.infer<
  typeof UpdatePlatformOperatorDto
>;

export const PlatformAuditQueryDto = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
  search: z.string().trim().optional(),
  action: z.string().trim().optional(),
  entityType: z.string().trim().optional(),
  organizationId: z.uuid().optional(),
  fromDate: z.string().trim().optional(),
  toDate: z.string().trim().optional(),
});
export type PlatformAuditQueryDtoType = z.infer<typeof PlatformAuditQueryDto>;
