import crypto from "node:crypto";
import { BuyerPermission, OrganizationStatus, UserRole } from "@prisma/client";
import { z } from "zod";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import PasswordService from "@/lib/brcypt.mts";
import { resolvePortalOrigin } from "@/lib/portalUrl.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { enqueueEmail } from "@/modules/notification/email-outbox.mts";
import { readCommercialPolicy } from "@/modules/billing/domain/commercial-policy-runtime.mts";

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(200));
const passwordSchema = z
  .string()
  .min(8)
  .max(72)
  .regex(/[A-Z]/)
  .regex(/[a-z]/)
  .regex(/[0-9]/)
  .regex(/[^A-Za-z0-9]/)
  .regex(/^[\x20-\x7E]+$/);

export const StartCustomerRegistrationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: emailSchema,
  password: passwordSchema,
  organizationName: z.string().trim().min(2).max(160),
  organizationSlug: z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/),
  companyType: z.string().trim().max(80).optional(),
});

export const VerifyCustomerRegistrationSchema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/i) });
export const ResendCustomerRegistrationSchema = z.object({
  email: emailSchema,
  organizationSlug: z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/),
});
export type StartCustomerRegistrationDto = z.infer<typeof StartCustomerRegistrationSchema>;

const GENERIC_START = "If the details are eligible, a verification email will be sent.";
const GENERIC_VERIFY =
  "The verification link is invalid or expired. Request a new email and try again.";
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

function automaticTrialPolicy(env: NodeJS.ProcessEnv = process.env) {
  let policy;
  try { policy = readCommercialPolicy(env); } catch { return null; }
  const trial = policy.trial;
  if (!trial.approved || !trial.decisionRef || !trial.policyVersion || trial.enabled !== true ||
    trial.durationDays !== 30 || trial.perOrganizationLimit !== 1 || trial.paymentMethodRequired !== false ||
    trial.postExpiryBehavior !== "SUSPEND" || env.BILLING_ENTITLEMENT_BRIDGE_ENABLED !== "true" ||
    !policy.entitlementActivation.approved || !policy.entitlementActivation.decisionRef ||
    policy.entitlementActivation.enabled !== true || !policy.trialCatalog.approved || !policy.trialCatalog.decisionRef ||
    policy.trialCatalog.enabled !== true || policy.trialCatalog.planCode !== "BASIC" ||
    policy.trialCatalog.decoupledFromPaidPricing !== true || !policy.trialCatalog.decouplingDecisionRef || !policy.trialCatalog.code || !policy.trialCatalog.version ||
    env.BILLING_TRIAL_CATALOG_ENABLED !== "true") return null;
  return { policy };
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function createToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

function registrationEnabled(): boolean {
  const value = process.env.CUSTOMER_REGISTRATION_ENABLED?.trim().toLowerCase();
  if (value && value !== "true" && value !== "false") {
    throw new Error("CUSTOMER_REGISTRATION_ENABLED must be true or false");
  }
  // Default to enabled unless explicitly set to "false".
  return value !== "false";
}

export class CustomerRegistrationService {
  async start(input: StartCustomerRegistrationDto): Promise<{ message: string }> {
    if (!registrationEnabled()) throw new AppError("Customer registration is not enabled in this environment.", 503);
    if (process.env.EMAIL_OUTBOX_ENABLED !== "true") {
      throw new AppError("Customer registration verification email delivery is unavailable.", 503);
    }
    const email = input.email.trim().toLowerCase();
    const now = new Date();
    await prisma.customerRegistration.deleteMany({
      where: { consumedAt: null, expiresAt: { lte: now } },
    });
    const passwordHash = await PasswordService.hash(input.password);
    const token = createToken();
    const tokenHash = hashToken(token);
    try {
      const queued = await prisma.$transaction(async (tx) => {
        const existing = await tx.customerRegistration.findUnique({ where: { organizationSlug: input.organizationSlug } });
        if (existing?.consumedAt) return false;
        if (existing && existing.email !== email) {
          throw new AppError("That organization URL is unavailable. Choose another.", 409);
        }
        const organization = await tx.organization.findUnique({
          where: { slug: input.organizationSlug },
          select: { id: true },
        });
        if (organization) throw new AppError("That organization URL is unavailable. Choose another.", 409);
        const data = {
          email,
          name: input.name.trim(),
          passwordHash,
          organizationName: input.organizationName.trim(),
          organizationSlug: input.organizationSlug,
          companyType: input.companyType?.trim() || null,
          tokenHash,
          expiresAt: new Date(now.getTime() + TOKEN_TTL_MS),
        };
        const record = existing
          ? await tx.customerRegistration.update({ where: { id: existing.id }, data })
          : await tx.customerRegistration.create({ data });
        const verificationUrl = `${resolvePortalOrigin()}/auth/verify-email#token=${encodeURIComponent(token)}`;
        await enqueueEmail(tx, { recipient: email, template: "REGISTRATION_VERIFICATION", payload: { name: input.name.trim(), verificationUrl, expiresInHours: 24 }, idempotencyKey: `registration-verification:${record.id}:${tokenHash}` });
        return true;
      });
      if (!queued) return { message: GENERIC_START };
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "P2002") {
        throw new AppError("That organization URL is unavailable. Choose another.", 409);
      }
      throw error;
    }
    return { message: GENERIC_START };
  }

  async resend(input: z.infer<typeof ResendCustomerRegistrationSchema>): Promise<{ message: string }> {
    if (!registrationEnabled()) throw new AppError("Customer registration is not enabled in this environment.", 503);
    if (process.env.EMAIL_OUTBOX_ENABLED !== "true") {
      throw new AppError("Customer registration verification email delivery is unavailable.", 503);
    }
    const { email, organizationSlug } = ResendCustomerRegistrationSchema.parse(input);
    const record = await prisma.customerRegistration.findUnique({ where: { organizationSlug } });
    if (!record || record.email !== email || record.consumedAt) return { message: GENERIC_START };
    const token = createToken();
    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);
    await prisma.$transaction(async (tx) => {
      const updated = await tx.customerRegistration.updateMany({
        where: { id: record.id, consumedAt: null },
        data: { tokenHash: hashToken(token), expiresAt, verifiedAt: null },
      });
      if (updated.count) {
        const verificationUrl = `${resolvePortalOrigin()}/auth/verify-email#token=${encodeURIComponent(token)}`;
        await enqueueEmail(tx, { recipient: email, template: "REGISTRATION_VERIFICATION", payload: { name: record.name, verificationUrl, expiresInHours: 24 }, idempotencyKey: `registration-verification:${record.id}:${hashToken(token)}` });
      }
    });
    return { message: GENERIC_START };
  }

  async verify(token: string): Promise<{ completed: boolean; organizationSlug?: string; trialStarted?: boolean; trialEndsAt?: string; trialPolicyVersion?: string; message: string }> {
    if (!registrationEnabled()) throw new AppError("Customer registration is not enabled in this environment.", 503);
    const tokenHash = hashToken(VerifyCustomerRegistrationSchema.parse({ token }).token);
    const result = await prisma.$transaction(async (tx) => {
      const registration = await tx.customerRegistration.findUnique({ where: { tokenHash } });
      if (!registration) return null;
      if (registration.expiresAt <= new Date()) return null;
      if (registration.consumedAt) return { completed: true as const, organizationSlug: registration.organizationSlug, trialStarted: false };

      const now = new Date();
      const automaticTrial = automaticTrialPolicy();
      let selectedPlanId: string;
      let trialCatalog: { id: string; policyVersion: string; trialDecisionRef: string; entitlementDecisionRef: string; catalogDecisionRef: string; decouplingDecisionRef: string; durationDays: number; perOrganizationLimit: number; paymentMethodRequired: boolean; postExpiryBehavior: string } | null = null;
      if (automaticTrial) {
        const basic = await tx.plan.findFirst({
          where: { code: "BASIC", isActive: true, isInternal: false, publicationStatus: "PUBLIC", trialDurationDays: 30 },
          select: { id: true },
        });
        if (!basic) throw new AppError("BASIC trial plan configuration is unavailable.", 503);
        const catalog = await tx.trialCatalogEntry.findFirst({ where: {
          code: automaticTrial.policy.trialCatalog.code!, version: automaticTrial.policy.trialCatalog.version!, planId: basic.id,
          enabled: true, durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND",
          policyVersion: automaticTrial.policy.trial.policyVersion!, trialDecisionRef: automaticTrial.policy.trial.decisionRef!,
          entitlementDecisionRef: automaticTrial.policy.entitlementActivation.decisionRef!, catalogDecisionRef: automaticTrial.policy.trialCatalog.decisionRef!,
          decouplingDecisionRef: automaticTrial.policy.trialCatalog.decouplingDecisionRef!, effectiveFrom: { lte: now }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: now } }],
        } });
        if (!catalog) throw new AppError("Approved BASIC trial catalog configuration is unavailable.", 503);
        trialCatalog = catalog;
        selectedPlanId = basic.id;
      } else {
        const onboardingPlan = await tx.plan.findFirst({
          where: { code: "ONBOARDING_PENDING", isActive: true, isInternal: true },
          select: {
            id: true,
            maxVendors: true,
            maxSuperAdmins: true,
            maxEmployees: true,
            storageMb: true,
            featureVendorPortal: true,
            featureRfq: true,
            featureBidSubmission: true,
            featureNegotiations: true,
            featureBudget: true,
            featurePurchaseOrders: true,
            featureApprovalWorkflow: true,
            featureAdvancedAnalytics: true,
            featureEmailNotifications: true,
            featureReminders: true,
            featureAuditLogs: true,
            featureRbac: true,
            featureMfa: true,
            featureWhiteLabel: true,
          },
        });
        if (!onboardingPlan) throw new AppError("Onboarding plan configuration is unavailable.", 503);
        const planIsClosed = [
          onboardingPlan.maxVendors, onboardingPlan.maxSuperAdmins, onboardingPlan.maxEmployees, onboardingPlan.storageMb,
        ].every((limit) => limit === 0) && [
          onboardingPlan.featureVendorPortal, onboardingPlan.featureRfq, onboardingPlan.featureBidSubmission,
          onboardingPlan.featureNegotiations, onboardingPlan.featureBudget, onboardingPlan.featurePurchaseOrders,
          onboardingPlan.featureApprovalWorkflow, onboardingPlan.featureAdvancedAnalytics,
          onboardingPlan.featureEmailNotifications, onboardingPlan.featureReminders, onboardingPlan.featureAuditLogs,
          onboardingPlan.featureRbac, onboardingPlan.featureMfa, onboardingPlan.featureWhiteLabel,
        ].every((enabled) => enabled === false);
        if (!planIsClosed) throw new AppError("Onboarding plan configuration is unsafe.", 503);
        selectedPlanId = onboardingPlan.id;
      }
      const organization = await tx.organization.create({
        data: {
          name: registration.organizationName,
          slug: registration.organizationSlug,
          companyName: registration.organizationName,
          companyType: registration.companyType,
          billingEmail: registration.email,
          status: OrganizationStatus.ACTIVE,
          planId: selectedPlanId,
          billingEnforced: true,
        },
      });
      const user = await tx.user.create({
        data: {
          email: registration.email,
          name: registration.name,
          passwordHash: registration.passwordHash,
          role: UserRole.BUYER,
          buyerPermission: BuyerPermission.PROCUREMENT_ADMIN,
          organizationId: organization.id,
        },
      });
      const billingCustomer = await tx.billingCustomer.create({
        data: { organizationId: organization.id, contactEmail: registration.email },
      });
      let trialEndsAt: Date | undefined;
      if (automaticTrial && trialCatalog) {
        trialEndsAt = new Date(now);
        trialEndsAt.setUTCDate(trialEndsAt.getUTCDate() + trialCatalog.durationDays);
        const idempotencyKey = `customer-registration-trial:${registration.id}`;
        const subscription = await tx.organizationSubscription.create({ data: {
          organizationId: organization.id, billingCustomerId: billingCustomer.id, trialCatalogEntryId: trialCatalog.id,
          idempotencyKey, status: "TRIALING", version: 1, currentPeriodStart: now,
          currentPeriodEnd: trialEndsAt, trialEndsAt,
        } });
        const trialMetadata = {
          planCode: "BASIC", interval: "MONTH", durationDays: 30,
          policyVersion: trialCatalog.policyVersion,
          decisionRef: trialCatalog.trialDecisionRef,
          entitlementDecisionRef: trialCatalog.entitlementDecisionRef,
          catalogDecisionRef: trialCatalog.catalogDecisionRef,
          decouplingDecisionRef: trialCatalog.decouplingDecisionRef,
          trialCatalogEntryId: trialCatalog.id,
          source: "VERIFIED_CUSTOMER_REGISTRATION",
        };
        await tx.subscriptionHistory.create({ data: {
          subscriptionId: subscription.id, idempotencyKey: `trial-start:${subscription.id}`,
          toStatus: "TRIALING", source: "CUSTOMER_REGISTRATION", reason: "Versioned BASIC trial began on verified organization activation.",
          metadata: { ...trialMetadata, trialEndsAt: trialEndsAt.toISOString() }, occurredAt: now,
        } });
        await tx.billingAuditLog.create({ data: {
          organizationId: organization.id, actorUserId: user.id, action: "CORE_TRIAL_ENROLLED",
          entityType: "OrganizationSubscription", entityId: subscription.id,
          details: { ...trialMetadata, trialEndsAt: trialEndsAt.toISOString() }, occurredAt: now,
        } });
      }
      await tx.notification.create({
        data: {
          userId: user.id,
          organizationId: organization.id,
          title: "Organization setup complete",
          bodyText: trialEndsAt ? "Your BASIC trial is active for 30 days. It will not automatically convert to a paid plan." : "Your organization is ready. Billing configuration is pending, so product access is not active yet.",
          actionUrl: "/buyer/billing",
          dedupeKey: `customer-onboarding:${organization.id}:welcome`,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: organization.id,
          entityType: "Organization",
          entityId: organization.id,
          action: "CUSTOMER_SELF_SERVICE_ONBOARDED",
          performedByUserId: user.id,
          description: "Organization created through verified customer registration.",
          changePayload: { planCode: automaticTrial ? "BASIC" : "ONBOARDING_PENDING", billingEnforced: true,
            ...(automaticTrial ? { trial: { policyVersion: automaticTrial.policy.trial.policyVersion, trialEndsAt: trialEndsAt?.toISOString() } } : {}) },
        },
      });
      const consumed = await tx.customerRegistration.updateMany({
        where: { id: registration.id, consumedAt: null, expiresAt: { gt: new Date() } },
        data: { verifiedAt: new Date(), consumedAt: new Date(), passwordHash: "CONSUMED" },
      });
      if (consumed.count !== 1) throw new AppError(GENERIC_VERIFY, 400);
      return { completed: true as const, organizationSlug: organization.slug, trialStarted: Boolean(trialEndsAt), ...(trialEndsAt ? { trialEndsAt: trialEndsAt.toISOString(), trialPolicyVersion: automaticTrial?.policy.trial.policyVersion ?? undefined } : {}) };
    }, { isolationLevel: "Serializable" });

    if (!result) throw new AppError(GENERIC_VERIFY, 400);
    return { ...result, message: result.trialStarted ? "Email verified. Your BASIC trial is active; sign in to continue." : "Email verified. Sign in to continue to billing setup." };
  }
}

export const customerRegistrationService = new CustomerRegistrationService();
