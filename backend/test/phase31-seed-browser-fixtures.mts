import { randomBytes, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import bcrypt from "bcrypt";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";

if (process.env.NODE_ENV !== "test" || process.env.BIDMI_TEST_TARGET_KIND !== "DISPOSABLE_POSTGRES_CLUSTER") {
  throw new Error("Phase 31 browser fixture seeding requires a disposable test database");
}
const fixturePath = process.env.BIDMI_PHASE14_FIXTURE_FILE;
if (!fixturePath) throw new Error("BIDMI_PHASE14_FIXTURE_FILE is required");
const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
const tag = randomUUID().replaceAll("-", "").slice(0, 12);
const businessPlan = await prisma.plan.findUnique({ where: { code: "BUSINESS" } });
if (!businessPlan) throw new Error("Synthetic Business plan was not created by migrations");
const publicBasicPlan = await prisma.plan.update({ where: { code: "BASIC" }, data: { trialDurationDays: 30 } });
const approvalRef = "phase31-disposable-fixture-only";
const trialCatalog = await prisma.trialCatalogEntry.create({ data: {
  code: "BASIC_FREE_TRIAL", version: 1, planId: publicBasicPlan.id, durationDays: 30,
  perOrganizationLimit: 1, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND",
  policyVersion: "phase31-basic-30-day-v1", trialDecisionRef: approvalRef, entitlementDecisionRef: approvalRef,
  catalogDecisionRef: approvalRef, decouplingDecisionRef: approvalRef,
  effectiveFrom: new Date(Date.now() - 60_000), enabled: true,
} });
const legacyTag = randomUUID().replaceAll("-", "").slice(0, 12);
const basicPlan = await prisma.plan.create({
  data: {
    // This is an internal legacy-only fixture. Migrations seed the public
    // BASIC plan, so keep the disposable fixture namespaced per runner.
    code: `PHASE31_LEGACY_${legacyTag.toUpperCase()}`,
    name: "Basic",
    description: "Internal-only legacy billing fixture; not a commercial offer.",
    sortOrder: 0,
    isActive: true,
    isInternal: true,
    featureVendorPortal: false,
    featureRfq: false,
    featureBidSubmission: false,
    featureNegotiations: false,
    featureBudget: false,
    featurePurchaseOrders: false,
    featureApprovalWorkflow: false,
    featureAdvancedAnalytics: false,
    featureEmailNotifications: false,
    featureReminders: false,
    featureAuditLogs: false,
    featureRbac: false,
    featureMfa: false,
    featureWhiteLabel: false,
  },
});
const legacyOrganization = await prisma.organization.create({
  data: {
    name: "Phase 31 Synthetic Legacy Procurement Organization",
    slug: `phase31-legacy-${legacyTag}`,
    companyName: "Phase 31 Synthetic Legacy Procurement Organization",
    planId: basicPlan.id,
    billingEnforced: false,
  },
});
const legacyAccount = {
  email: `phase31-legacy-buyer-${legacyTag}@example.invalid`,
  password: randomBytes(24).toString("base64url"),
};
await prisma.user.create({
  data: {
    email: legacyAccount.email,
    name: "Phase 31 Synthetic Legacy Buyer",
    passwordHash: await bcrypt.hash(legacyAccount.password, 12),
    role: "BUYER",
    buyerPermission: "PROCUREMENT_ADMIN",
    organizationId: legacyOrganization.id,
  },
});
await prisma.iravyaProcurementSubscription.create({
  data: {
    organizationId: legacyOrganization.id,
    status: "ACTIVE",
    tier: "PLATINUM",
  },
});
fixture.phase31Legacy = { organization: { id: legacyOrganization.id, slug: legacyOrganization.slug }, account: legacyAccount };
const planCode = `PHASE31_${tag.toUpperCase()}`;
const plan = await prisma.plan.create({
  data: {
    code: planCode,
    name: "Phase 31 Disposable Test Plan",
    description: "Synthetic public plan for isolated browser billing and trial fixtures only.",
    sortOrder: 999,
    isActive: true,
    isInternal: false,
    publicationStatus: "PUBLIC",
    trialDurationDays: 30,
    maxVendors: businessPlan.maxVendors,
    maxSuperAdmins: businessPlan.maxSuperAdmins,
    maxEmployees: businessPlan.maxEmployees,
    storageMb: businessPlan.storageMb,
    featureVendorPortal: businessPlan.featureVendorPortal,
    featureRfq: businessPlan.featureRfq,
    featureBidSubmission: businessPlan.featureBidSubmission,
    featureNegotiations: businessPlan.featureNegotiations,
    featureBudget: businessPlan.featureBudget,
    featurePurchaseOrders: businessPlan.featurePurchaseOrders,
    featureApprovalWorkflow: businessPlan.featureApprovalWorkflow,
    featureAdvancedAnalytics: businessPlan.featureAdvancedAnalytics,
    featureEmailNotifications: businessPlan.featureEmailNotifications,
    featureReminders: businessPlan.featureReminders,
    featureAuditLogs: businessPlan.featureAuditLogs,
    featureRbac: businessPlan.featureRbac,
    featureMfa: businessPlan.featureMfa,
    featureWhiteLabel: businessPlan.featureWhiteLabel,
  },
});
await prisma.planProcurementEntitlement.create({
  data: {
    planId: plan.id,
    enabled: true,
    tier: "TRIAL",
    monthlyRequestLimit: 1,
    catalogIndustries: [],
    allowVendorNameVisibility: false,
    offerTiers: [],
  },
});
fixture.phase31AutoTrial = { code: trialCatalog.code, version: trialCatalog.version, decisionRef: approvalRef, decouplingDecisionRef: approvalRef };
const organization = await prisma.organization.create({
  data: {
    name: "Phase 31 Synthetic Billing Organization",
    slug: `phase31-billing-${tag}`,
    companyName: "Phase 31 Synthetic Billing Organization",
    billingEmail: `phase31-billing-${tag}@example.invalid`,
    planId: plan.id,
    billingEnforced: true,
  },
});
const account = {
  email: `phase31-billing-admin-${tag}@example.invalid`,
  password: randomBytes(24).toString("base64url"),
};
await prisma.user.create({
  data: {
    email: account.email,
    name: "Phase 31 Synthetic Billing Administrator",
    passwordHash: await bcrypt.hash(account.password, 12),
    role: "BUYER",
    buyerPermission: "PROCUREMENT_ADMIN",
    organizationId: organization.id,
  },
});
const razorpayPlanId = `plan_test_phase31_${tag}`;
const planPrice = await prisma.planPrice.create({
  data: {
    planId: plan.id,
    version: 31,
    // Keep the approved disposable mapping separate from the public Business
    // monthly draft row inspected by the Platform Admin workflow test.
    interval: "YEAR",
    currency: "INR",
    amountMinor: 100,
    isApproved: true,
    razorpayPlanId,
    effectiveFrom: new Date(Date.now() - 60 * 60 * 1000),
  },
});
const billingCustomer = await prisma.billingCustomer.create({ data: { organizationId: organization.id } });
const subscription = await prisma.organizationSubscription.create({
  data: {
    organizationId: organization.id,
    billingCustomerId: billingCustomer.id,
    planPriceId: planPrice.id,
    status: "TRIALING",
    idempotencyKey: `phase31-trial-${tag}`,
    razorpaySubscriptionId: `sub_test_phase31_${tag}`,
    trialEndsAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
  },
});
fixture.phase31Billing = { organization: { id: organization.id, slug: organization.slug }, account, planCode, planPriceId: planPrice.id, subscriptionId: subscription.id, razorpayPlanId };
await writeFile(fixturePath, JSON.stringify(fixture, null, 2), { mode: 0o600 });
await prisma.$disconnect();
process.stdout.write("Seeded a disposable synthetic trial tenant and approved test-only annual plan fixture.\n");
