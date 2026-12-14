import { z } from "zod";
import { OrganizationStatus } from "@prisma/client";
import { StrongPasswordSchema } from "@/modules/auth/dto/reset-password.dto.mts";

export const FIXED_PLAN_CODES = ["BASIC", "BUSINESS", "ENTERPRISE"] as const;
export type FixedPlanCode = typeof FIXED_PLAN_CODES[number];
const planCodeSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,39}$/);
const planPublicationStatusSchema = z.enum(["DRAFT", "PUBLIC", "HIDDEN", "ARCHIVED"]);
const planPricingInputSchema = z.object({
  interval: z.enum(["MONTH", "YEAR"]),
  amountMinor: z.number().int().min(0).max(2_147_483_647),
  listAmountMinor: z.number().int().min(0).max(2_147_483_647).nullable().optional(),
  connectToRazorpay: z.boolean().optional().default(false),
  razorpayPlanId: z.string().trim().max(128).regex(/^plan_[A-Za-z0-9_-]{1,123}$/, "Enter a valid Razorpay Plan ID").nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.listAmountMinor != null && value.listAmountMinor < value.amountMinor) {
    ctx.addIssue({ code: "custom", path: ["listAmountMinor"], message: "Regular price must be at least the organization price." });
  }
  if (value.amountMinor === 0 && (value.razorpayPlanId || value.connectToRazorpay)) {
    ctx.addIssue({ code: "custom", path: ["razorpayPlanId"], message: "₹0 Offline / Custom plans do not use a Razorpay Plan ID." });
  }
  if (!value.connectToRazorpay && value.razorpayPlanId) {
    ctx.addIssue({ code: "custom", path: ["razorpayPlanId"], message: "Enable Connect to Razorpay before entering a Razorpay Plan ID." });
  }
});
export type PlanPricingInputType = z.infer<typeof planPricingInputSchema>;

const supportTierSchema = z
  .enum(["48h", "24h", "2h", "8x5", "custom"])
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
};

const planLimitFields = {
  maxVendors: z.number().int().positive().max(2_147_483_647).nullable().optional(),
  maxSuperAdmins: z.number().int().positive().max(2_147_483_647).nullable().optional(),
  maxEmployees: z.number().int().positive().max(2_147_483_647).nullable().optional(),
  monthlyBidLimit: z.number().int().positive().max(2_147_483_647).nullable().optional(),
  storageMb: z.number().int().positive().max(2_147_483_647).nullable().optional(),
  description: z.string().max(500).trim().optional().nullable(),
  supportTier: supportTierSchema,
  sortOrder: z.number().int().min(0).max(2_147_483_647).optional(),
};

const procurementPlanSettings = z.object({
  enabled: z.boolean(),
  tier: z.enum(["TRIAL", "UNIVERSAL"]).optional(),
  monthlyRequestLimit: z.number().int().positive().max(2_147_483_647).nullable(),
  catalogIndustries: z.array(z.string().trim().min(1).max(100)).max(100).transform((values) => [...new Set(values)]),
  allowVendorNameVisibility: z.boolean(),
  offerTiers: z.array(z.enum(["L1", "L2", "L3"])).max(3).transform((values) => [...new Set(values)]).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.tier === "UNIVERSAL" && value.monthlyRequestLimit != null) {
    ctx.addIssue({ code: "custom", path: ["monthlyRequestLimit"], message: "Universal procurement has no monthly request limit" });
  }
});

export const CreatePlanDto = z.object({
  code: planCodeSchema,
  name: z.string().trim().min(2).max(120),
  pricing: planPricingInputSchema.optional(),
  procurement: procurementPlanSettings.optional(),
  publicationStatus: planPublicationStatusSchema.optional().default("DRAFT"),
  isDefault: z.boolean().optional().default(false),
  trialDurationDays: z.number().int().min(1).max(365).nullable().optional(),
  salesAssisted: z.boolean().optional().default(false),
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
  sortOrder: z.number().int().min(0).max(2_147_483_647).optional().default(0),
}).strict();
export type CreatePlanDtoType = z.infer<typeof CreatePlanDto>;

export const UpdatePlanDto = z
  .object({
    procurement: procurementPlanSettings.optional(),
    name: z.string().trim().min(2).max(120).optional(),
    pricing: planPricingInputSchema.optional(),
    publicationStatus: planPublicationStatusSchema.optional(),
    isDefault: z.boolean().optional(),
    trialDurationDays: z.number().int().min(1).max(365).nullable().optional(),
    salesAssisted: z.boolean().optional(),
    maxVendors: planLimitFields.maxVendors,
    maxSuperAdmins: planLimitFields.maxSuperAdmins,
    maxEmployees: planLimitFields.maxEmployees,
    storageMb: planLimitFields.storageMb,
    description: planLimitFields.description,
    supportTier: planLimitFields.supportTier,
    sortOrder: planLimitFields.sortOrder,
    ...planFeatureFields,
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one field required",
  });
export type UpdatePlanDtoType = z.infer<typeof UpdatePlanDto>;

export const CreateOrganizationDto = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase kebab-case"),
  planCode: planCodeSchema,
  planPriceId: z.uuid().optional().nullable(),
  platformAccessUntil: z.iso.date().nullable().optional(),
  planAssignmentReason: z.string().trim().min(10).max(500),
  status: z
    .nativeEnum(OrganizationStatus)
    .optional()
    .default(OrganizationStatus.ACTIVE),
  adminName: z.string().trim().min(2).max(100),
  adminEmail: z.email().trim().toLowerCase().max(254),
  adminPassword: StrongPasswordSchema,
  adminPhone: phoneSchema.optional(),
});
export type CreateOrganizationDtoType = z.infer<typeof CreateOrganizationDto>;

export const UpdateOrganizationDto = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    status: z.nativeEnum(OrganizationStatus).optional(),
    planCode: planCodeSchema.optional(),
    planPriceId: z.uuid().optional().nullable(),
    platformAccessUntil: z.iso.date().nullable().optional(),
    planAssignmentReason: z.string().trim().min(10).max(500).optional(),
    forcePlanOverride: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one field required",
  })
  .refine((d) => (d.planCode === undefined && d.planPriceId === undefined && d.platformAccessUntil === undefined) || d.planAssignmentReason !== undefined, {
    path: ["planAssignmentReason"],
    message: "A reason is required when assigning an organization plan",
  })
  .refine((d) => d.forcePlanOverride !== true || (d.planCode !== undefined || d.planPriceId !== undefined || d.platformAccessUntil !== undefined), {
    path: ["forcePlanOverride"],
    message: "Administrative override requires a plan assignment",
  });
export type UpdateOrganizationDtoType = z.infer<typeof UpdateOrganizationDto>;

export const ListOrganizationsQueryDto = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
  search: z.string().trim().max(200).optional(),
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

export const DuplicatePlanDto = z.object({
  newCode: planCodeSchema,
  newName: z.string().trim().min(2).max(120),
  description: z.string().max(500).trim().optional().nullable(),
}).strict();
export type DuplicatePlanDtoType = z.infer<typeof DuplicatePlanDto>;

export const AssignPlanDto = z.object({
  planCode: planCodeSchema,
  planPriceId: z.uuid().optional().nullable(),
  platformAccessUntil: z.iso.date().nullable().optional(),
  reason: z.string().trim().min(10).max(500),
  forcePlanOverride: z.boolean().optional(),
});
export type AssignPlanDtoType = z.infer<typeof AssignPlanDto>;

export const CreatePlatformOperatorDto = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.email().trim().toLowerCase().max(254),
  phone: phoneSchema.optional(),
  password: StrongPasswordSchema,
});
export type CreatePlatformOperatorDtoType = z.infer<
  typeof CreatePlatformOperatorDto
>;

export const UpdatePlatformOperatorDto = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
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

export const UpdateOrganizationEntitlementPolicyDto = z
  .object({
    entitlementPolicyVersion: z.enum(["LEGACY_V1", "WEBSITE_ALIGNED_V2"]).optional(),
    customMaxEmployees: z.number().int().positive().max(2_147_483_647).nullable().optional(),
    customEmployeesUnlimited: z.boolean().optional(),
    customMaxSuperAdmins: z.number().int().positive().max(2_147_483_647).nullable().optional(),
    customSuperAdminsUnlimited: z.boolean().optional(),
    customStorageMb: z.number().int().positive().max(2_147_483_647).nullable().optional(),
    customStorageUnlimited: z.boolean().optional(),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict()
  .refine(
    (d) => !(d.customEmployeesUnlimited === true && d.customMaxEmployees != null),
    { message: "Cannot set both customEmployeesUnlimited and finite customMaxEmployees" },
  )
  .refine(
    (d) => !(d.customSuperAdminsUnlimited === true && d.customMaxSuperAdmins != null),
    { message: "Cannot set both customSuperAdminsUnlimited and finite customMaxSuperAdmins" },
  )
  .refine(
    (d) => !(d.customStorageUnlimited === true && d.customStorageMb != null),
    { message: "Cannot set both customStorageUnlimited and finite customStorageMb" },
  );
export type UpdateOrganizationEntitlementPolicyDtoType = z.infer<typeof UpdateOrganizationEntitlementPolicyDto>;
