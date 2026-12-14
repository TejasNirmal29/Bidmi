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
let reconciledTrialCatalog: typeof trialCatalog | null = null;
if (process.env.BIDMI_PHASE31_SEED_RECONCILED_BILLING === "true") {
  // Use BID MI's immutable Basic trial catalog row. A local-only row with
  // different terms is rejected by the same entitlement validator used by
  // the application, which made browser fixtures appear expired/unentitled.
  reconciledTrialCatalog = await prisma.trialCatalogEntry.findFirst({
    where: {
      code: "BIDMI_BASIC_30D_NO_CARD", version: 1, planId: publicBasicPlan.id,
      durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false,
      postExpiryBehavior: "SUSPEND", policyVersion: "BIDMI_BASIC_30D_NO_CARD_V1",
      trialDecisionRef: "BIDMI_PRODUCT_TRIAL_TERMS_V1",
      entitlementDecisionRef: "BIDMI_PRODUCT_BASIC_ENTITLEMENTS_V1",
      catalogDecisionRef: "BIDMI_PRODUCT_TRIAL_CATALOG_V1",
      decouplingDecisionRef: "BIDMI_PRODUCT_NO_CARD_TRIAL_V1", enabled: true,
      effectiveFrom: { lte: new Date() },
      OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: new Date() } }],
    },
  });
  if (!reconciledTrialCatalog) throw new Error("The immutable Basic 30-day trial catalog row is required for Phase 31 billing fixtures");
}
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

if (reconciledTrialCatalog) {
  const trialTag = randomUUID().replaceAll("-", "").slice(0, 12);
  const trialAccount = { email: `phase31-basic-trial-${trialTag}@example.invalid`, password: randomBytes(24).toString("base64url") };
  const trialOrganization = await prisma.organization.create({ data: {
    name: "Phase 31 Synthetic Basic Free Trial Organization",
    slug: `phase31-basic-trial-${trialTag}`,
    companyName: "Phase 31 Synthetic Basic Free Trial Organization",
    billingEmail: trialAccount.email,
    planId: publicBasicPlan.id,
    billingEnforced: true,
  } });
  await prisma.user.create({ data: {
    email: trialAccount.email,
    name: "Phase 31 Synthetic Basic Trial Administrator",
    passwordHash: await bcrypt.hash(trialAccount.password, 12),
    role: "BUYER",
    buyerPermission: "PROCUREMENT_ADMIN",
    organizationId: trialOrganization.id,
  } });
  const trialCustomer = await prisma.billingCustomer.create({ data: { organizationId: trialOrganization.id, contactEmail: trialAccount.email } });
  const trialStartedAt = new Date();
  const trialEndsAt = new Date(trialStartedAt.getTime() + reconciledTrialCatalog.durationDays * 86_400_000);
  const trialSubscription = await prisma.organizationSubscription.create({ data: {
    organizationId: trialOrganization.id,
    billingCustomerId: trialCustomer.id,
    planPriceId: null,
    trialCatalogEntryId: reconciledTrialCatalog.id,
    status: "TRIALING",
    version: 1,
    idempotencyKey: `phase31-basic-trial-${trialTag}`,
    currentPeriodStart: trialStartedAt,
    currentPeriodEnd: trialEndsAt,
    trialEndsAt,
  } });
  fixture.phase31TrialBilling = {
    organization: { id: trialOrganization.id, slug: trialOrganization.slug },
    account: trialAccount,
    subscriptionId: trialSubscription.id,
    trialCatalogCode: reconciledTrialCatalog.code,
  };

  if (process.env.BIDMI_PHASE31_ONLY_GROUP === "platform-trial-management") {
    const recoveryTag = randomUUID().replaceAll("-", "").slice(0, 12);
    const recoveryEmail = `phase31-trial-recovery-${recoveryTag}@example.invalid`;
    const recoveryPassword = randomBytes(24).toString("base64url");
    const onboardingPlan = await prisma.plan.findUnique({ where: { code: "ONBOARDING_PENDING" } });
    if (!onboardingPlan) throw new Error("Platform trial recovery fixture requires the internal onboarding plan");
    const recoveryOrganization = await prisma.organization.create({ data: {
      name: `Phase 31 Trial Recovery ${recoveryTag}`,
      slug: `phase31-trial-recovery-${recoveryTag}`,
      companyName: `Phase 31 Trial Recovery ${recoveryTag}`,
      billingEmail: recoveryEmail,
      planId: onboardingPlan.id,
      billingEnforced: true,
    } });
    await prisma.billingCustomer.create({ data: { organizationId: recoveryOrganization.id, contactEmail: recoveryEmail } });
    await prisma.customerRegistration.create({ data: {
      email: recoveryEmail,
      name: "Phase 31 Trial Recovery Buyer",
      passwordHash: await bcrypt.hash(recoveryPassword, 12),
      organizationName: recoveryOrganization.name,
      organizationSlug: recoveryOrganization.slug,
      tokenHash: randomUUID(),
      expiresAt: new Date(Date.now() + 86_400_000),
      verifiedAt: new Date(),
      consumedAt: new Date(),
    } });
    await prisma.user.create({ data: {
      email: recoveryEmail,
      name: "Phase 31 Trial Recovery Buyer",
      passwordHash: await bcrypt.hash(recoveryPassword, 12),
      role: "BUYER",
      buyerPermission: "PROCUREMENT_ADMIN",
      organizationId: recoveryOrganization.id,
    } });
    fixture.phase31TrialRecovery = {
      organization: { id: recoveryOrganization.id, name: recoveryOrganization.name, slug: recoveryOrganization.slug },
      account: { email: recoveryEmail, password: recoveryPassword },
    };
  }
}

if (process.env.BIDMI_PHASE31_ONLY_GROUP === "automatic-upgrade-demo") {
  // Static provider evidence in a disposable database permits exercising the
  // authenticated, non-chargeable demonstration path. This fixture does not
  // create an order, call a provider, collect a payment, issue an invoice, or
  // mutate a subscription after the fixture has been seeded.
  const publicPlans = await prisma.plan.findMany({
    where: { code: { in: ["BASIC", "BUSINESS", "ENTERPRISE"] }, isActive: true, isInternal: false, publicationStatus: "PUBLIC" },
  });
  const plansByCode = new Map(publicPlans.map((entry) => [entry.code, entry]));
  if (plansByCode.size !== 3) throw new Error("Automatic-upgrade browser fixtures require the three existing public plans");
  await prisma.plan.update({ where: { code: "ENTERPRISE" }, data: { salesAssisted: false } });

  const priceAmounts: Record<string, Record<"MONTH" | "YEAR", number>> = {
    BASIC: { MONTH: 10_001, YEAR: 100_001 },
    BUSINESS: { MONTH: 20_001, YEAR: 200_001 },
    ENTERPRISE: { MONTH: 50_001, YEAR: 500_001 },
  };
  const priceCatalog: Array<{ planCode: string; interval: "MONTH" | "YEAR"; amountMinor: number; currency: "INR"; razorpayPlanId: string }> = [];
  const priceRows = new Map<string, { id: string; amountMinor: number }>();
  for (const planCode of ["BASIC", "BUSINESS", "ENTERPRISE"] as const) {
    const plan = plansByCode.get(planCode)!;
    for (const interval of ["MONTH", "YEAR"] as const) {
      const amountMinor = priceAmounts[planCode][interval];
      const latest = await prisma.planPrice.aggregate({ where: { planId: plan.id, interval }, _max: { version: true } });
      // Razorpay resource IDs use an alphanumeric suffix; keep the seeded mock
      // mapping provider-shaped so the actual adapter's ID validation runs.
      const razorpayPlanId = `plan_phase31demo${planCode.toLowerCase()}${interval.toLowerCase()}${tag}`;
      const row = await prisma.planPrice.create({ data: {
        planId: plan.id, version: (latest._max.version ?? 0) + 1, interval, currency: "INR", amountMinor,
        isApproved: true, razorpayPlanId, effectiveFrom: new Date(Date.now() - 60_000),
      } });
      priceRows.set(`${planCode}:${interval}`, { id: row.id, amountMinor });
      priceCatalog.push({ planCode, interval, amountMinor, currency: "INR", razorpayPlanId });
    }
  }

  const buyerSpecs = [
    { sourcePlanCode: "BASIC", interval: "MONTH" },
    { sourcePlanCode: "BASIC", interval: "YEAR" },
    { sourcePlanCode: "BUSINESS", interval: "MONTH" },
    { sourcePlanCode: "BUSINESS", interval: "YEAR" },
  ] as const;
  const demoBuyers = [];
  for (const [index, spec] of buyerSpecs.entries()) {
    const buyerTag = randomUUID().replaceAll("-", "").slice(0, 12);
    const sourcePlan = plansByCode.get(spec.sourcePlanCode)!;
    const sourcePrice = priceRows.get(`${spec.sourcePlanCode}:${spec.interval}`)!;
    const organization = await prisma.organization.create({ data: {
      name: `Phase 31 Automatic Upgrade ${spec.sourcePlanCode} ${spec.interval}`,
      slug: `phase31-auto-upgrade-${buyerTag}`,
      companyName: `Phase 31 Automatic Upgrade ${spec.sourcePlanCode}`,
      planId: sourcePlan.id,
      billingEnforced: true,
    } });
    const account = { email: `phase31-auto-upgrade-${buyerTag}@example.invalid`, password: randomBytes(24).toString("base64url") };
    await prisma.user.create({ data: {
      email: account.email, name: `Phase 31 Upgrade Buyer ${index + 1}`,
      passwordHash: await bcrypt.hash(account.password, 12), role: "BUYER", buyerPermission: "PROCUREMENT_ADMIN", organizationId: organization.id,
    } });
    const customer = await prisma.billingCustomer.create({ data: { organizationId: organization.id, contactEmail: account.email } });
    const providerSubscriptionId = `sub_phase31_upgrade_${buyerTag}`;
    const now = new Date();
    const periodDays = spec.interval === "MONTH" ? 30 : 365;
    const periodStart = new Date(now.getTime() - periodDays * 86_400_000 / 2);
    const periodEnd = new Date(now.getTime() + periodDays * 86_400_000 / 2);
    const subscription = await prisma.organizationSubscription.create({ data: {
      organizationId: organization.id, billingCustomerId: customer.id, planPriceId: sourcePrice.id,
      status: "ACTIVE", idempotencyKey: `phase31-auto-upgrade-sub-${buyerTag}`, razorpaySubscriptionId: providerSubscriptionId,
      currentPeriodStart: periodStart, currentPeriodEnd: periodEnd,
    } });
    await prisma.paymentTransaction.create({ data: {
      organizationId: organization.id, subscriptionId: subscription.id, idempotencyKey: `phase31-auto-upgrade-payment-${buyerTag}`,
      razorpayPaymentId: `pay_phase31_upgrade_${buyerTag}`, amountMinor: sourcePrice.amountMinor, currency: "INR", status: "SUCCEEDED",
      providerCreatedAt: new Date(periodStart.getTime() + 1_000),
      providerPayload: { status: "captured", method: "card", subscription_id: providerSubscriptionId },
    } });
    demoBuyers.push({ sourcePlanCode: spec.sourcePlanCode, interval: spec.interval, organizationId: organization.id, slug: organization.slug, account });
  }

  const noCardTag = randomUUID().replaceAll("-", "").slice(0, 12);
  const noCardOrg = await prisma.organization.create({ data: {
    name: "Phase 31 Automatic Upgrade Ineligible Payment Method", slug: `phase31-auto-upgrade-no-card-${noCardTag}`,
    planId: plansByCode.get("BASIC")!.id, billingEnforced: true,
  } });
  const noCardAccount = { email: `phase31-auto-upgrade-no-card-${noCardTag}@example.invalid`, password: randomBytes(24).toString("base64url") };
  await prisma.user.create({ data: {
    email: noCardAccount.email, name: "Phase 31 Upgrade Ineligible Buyer",
    passwordHash: await bcrypt.hash(noCardAccount.password, 12), role: "BUYER", buyerPermission: "PROCUREMENT_ADMIN", organizationId: noCardOrg.id,
  } });
  const noCardCustomer = await prisma.billingCustomer.create({ data: { organizationId: noCardOrg.id, contactEmail: noCardAccount.email } });
  const noCardPrice = priceRows.get("BASIC:MONTH")!;
  const noCardSubscriptionId = `sub_phase31_no_card_${noCardTag}`;
  const noCardNow = new Date();
  const noCardSubscription = await prisma.organizationSubscription.create({ data: {
    organizationId: noCardOrg.id, billingCustomerId: noCardCustomer.id, planPriceId: noCardPrice.id,
    status: "ACTIVE", idempotencyKey: `phase31-auto-upgrade-no-card-sub-${noCardTag}`, razorpaySubscriptionId: noCardSubscriptionId,
    currentPeriodStart: new Date(noCardNow.getTime() - 15 * 86_400_000), currentPeriodEnd: new Date(noCardNow.getTime() + 15 * 86_400_000),
  } });
  await prisma.paymentTransaction.create({ data: {
    organizationId: noCardOrg.id, subscriptionId: noCardSubscription.id, idempotencyKey: `phase31-auto-upgrade-no-card-payment-${noCardTag}`,
    razorpayPaymentId: `pay_phase31_no_card_${noCardTag}`, amountMinor: noCardPrice.amountMinor, currency: "INR", status: "SUCCEEDED",
    providerCreatedAt: new Date(noCardNow.getTime() - 14 * 86_400_000),
    providerPayload: { status: "captured", method: "upi", subscription_id: noCardSubscriptionId },
  } });

  fixture.automaticUpgradeBuyers = demoBuyers;
  // Each supported source/destination/interval combination gets an isolated
  // authenticated tenant. Basic Monthly to Business is also exercised on both
  // viewport sizes; no provider or payment operation is performed here.
  const syntheticExecutionBuyers = [];
  const syntheticScenarios = [
    { sourcePlanCode: "BASIC", interval: "MONTH", destinationPlanCode: "BUSINESS", viewport: "desktop" },
    { sourcePlanCode: "BASIC", interval: "MONTH", destinationPlanCode: "BUSINESS", viewport: "mobile" },
    { sourcePlanCode: "BASIC", interval: "MONTH", destinationPlanCode: "ENTERPRISE", viewport: "desktop" },
    { sourcePlanCode: "BASIC", interval: "MONTH", destinationPlanCode: "ENTERPRISE", viewport: "mobile" },
    { sourcePlanCode: "BUSINESS", interval: "MONTH", destinationPlanCode: "ENTERPRISE", viewport: "desktop" },
    { sourcePlanCode: "BUSINESS", interval: "MONTH", destinationPlanCode: "ENTERPRISE", viewport: "mobile" },
    { sourcePlanCode: "BASIC", interval: "YEAR", destinationPlanCode: "BUSINESS", viewport: "desktop" },
    { sourcePlanCode: "BASIC", interval: "YEAR", destinationPlanCode: "BUSINESS", viewport: "mobile" },
    { sourcePlanCode: "BASIC", interval: "YEAR", destinationPlanCode: "ENTERPRISE", viewport: "desktop" },
    { sourcePlanCode: "BASIC", interval: "YEAR", destinationPlanCode: "ENTERPRISE", viewport: "mobile" },
    { sourcePlanCode: "BUSINESS", interval: "YEAR", destinationPlanCode: "ENTERPRISE", viewport: "desktop" },
    { sourcePlanCode: "BUSINESS", interval: "YEAR", destinationPlanCode: "ENTERPRISE", viewport: "mobile" },
  ] as const;
  for (const scenario of syntheticScenarios) {
    const buyerTag = randomUUID().replaceAll("-", "").slice(0, 12);
    const sourcePlan = plansByCode.get(scenario.sourcePlanCode)!;
    const source = priceRows.get(`${scenario.sourcePlanCode}:${scenario.interval}`)!;
    const organization = await prisma.organization.create({ data: {
      name: `Phase 31 Synthetic Upgrade ${scenario.sourcePlanCode} ${scenario.interval} ${buyerTag}`,
      slug: `phase31-syn-up-${buyerTag}`, companyName: `Phase 31 Synthetic Upgrade ${scenario.sourcePlanCode}`,
      planId: sourcePlan.id, billingEnforced: true,
    } });
    const account = { email: `phase31-syn-up-${buyerTag}@example.invalid`, password: randomBytes(24).toString("base64url") };
    await prisma.user.create({ data: {
      email: account.email, name: `Synthetic Upgrade ${scenario.sourcePlanCode} Buyer`, passwordHash: await bcrypt.hash(account.password, 12),
      role: "BUYER", buyerPermission: "PROCUREMENT_ADMIN", organizationId: organization.id,
    } });
    const customer = await prisma.billingCustomer.create({ data: { organizationId: organization.id, contactEmail: account.email } });
    // Use a provider-shaped identifier so the isolated Razorpay adapter can
    // validate this synthetic source subscription through its normal parser.
    const providerSubscriptionId = `sub_source${buyerTag}`;
    const now = new Date(Math.floor(Date.now() / 1000) * 1000); const periodDays = scenario.interval === "MONTH" ? 30 : 365;
    const periodStart = new Date(now.getTime() - periodDays * 86_400_000 / 2);
    const periodEnd = new Date(now.getTime() + periodDays * 86_400_000 / 2);
    const capturedAt = new Date(periodStart.getTime() + 2_000);
    const subscription = await prisma.organizationSubscription.create({ data: {
      organizationId: organization.id, billingCustomerId: customer.id, planPriceId: source.id, status: "ACTIVE",
      idempotencyKey: `phase31-synthetic-upgrade-sub-${buyerTag}`, razorpaySubscriptionId: providerSubscriptionId,
      currentPeriodStart: periodStart, currentPeriodEnd: periodEnd,
    } });
    await prisma.paymentTransaction.create({ data: {
      organizationId: organization.id, subscriptionId: subscription.id, idempotencyKey: `phase31-synthetic-upgrade-payment-${buyerTag}`,
      razorpayPaymentId: `syn_source_payment_${buyerTag}`, amountMinor: source.amountMinor, currency: "INR", status: "SUCCEEDED",
      providerCreatedAt: capturedAt, providerCapturedAt: capturedAt,
      providerPayload: { syntheticOnly: true, status: "captured", captured_at: capturedAt.toISOString(), subscription_id: providerSubscriptionId, method: "synthetic_source" },
    } });
    syntheticExecutionBuyers.push({ ...scenario, organizationId: organization.id, slug: organization.slug, account });
  }
  fixture.syntheticUpgradeBuyers = syntheticExecutionBuyers;
  fixture.automaticUpgradeNoCardBuyer = { organizationId: noCardOrg.id, slug: noCardOrg.slug, account: noCardAccount };
  fixture.automaticUpgradePriceCatalog = priceCatalog;
}

if (process.env.BIDMI_PHASE31_SEED_RECONCILED_BILLING === "true") {
  // History-dependent billing-management browser cases use an explicitly
  // synthetic reconciled Buyer. This is isolated fixture state, never a real
  // customer or provider operation.
  const tag = randomUUID().replaceAll("-", "").slice(0, 12);
  const buyerAccount = { email: `phase31-reconciled-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") };
  const organization = await prisma.organization.create({ data: {
    name: `Phase 31 Synthetic Reconciled Buyer ${tag}`,
    slug: `phase31-reconciled-${tag}`,
    companyName: "Synthetic Reconciled Buyer Ltd",
    billingEmail: buyerAccount.email,
    planId: businessPlan.id,
    billingEnforced: true,
  } });
  await prisma.user.create({ data: {
    email: buyerAccount.email,
    name: "Phase 31 Synthetic Reconciled Buyer",
    passwordHash: await bcrypt.hash(buyerAccount.password, 12),
    role: "BUYER",
    buyerPermission: "PROCUREMENT_ADMIN",
    organizationId: organization.id,
  } });
  const billingCustomer = await prisma.billingCustomer.create({ data: { organizationId: organization.id, contactEmail: buyerAccount.email } });
  const basicPlan = await prisma.plan.findUnique({ where: { code: "BASIC" } });
  if (!basicPlan) throw new Error("Reconciled billing fixture requires the existing public Basic plan");
  const configuredPlanIds = JSON.parse(process.env.BIDMI_PHASE31_LOCAL_PRICE_PLAN_IDS ?? "{}") as Record<string, unknown>;
  const catalog = [
    { code: "BASIC", interval: "MONTH" as const, amountMinor: 1_180_000 },
    { code: "BASIC", interval: "YEAR" as const, amountMinor: 14_160_000 },
    { code: "BUSINESS", interval: "MONTH" as const, amountMinor: 2_360_000 },
    { code: "BUSINESS", interval: "YEAR" as const, amountMinor: 28_320_000 },
    { code: "ENTERPRISE", interval: "MONTH" as const, amountMinor: 3_540_000 },
    { code: "ENTERPRISE", interval: "YEAR" as const, amountMinor: 42_480_000 },
  ];
  const prices = new Map<string, { id: string; amountMinor: number }>();
  for (const item of catalog) {
    const plan = await prisma.plan.findUnique({ where: { code: item.code } });
    if (!plan) throw new Error(`Reconciled billing fixture requires the existing ${item.code} plan`);
    const providerPlanId = configuredPlanIds[`${item.code}:${item.interval}`];
    if (typeof providerPlanId !== "string" || !providerPlanId.startsWith("plan_local_")) {
      throw new Error(`Reconciled billing fixture requires a local-only provider plan mapping for ${item.code}:${item.interval}`);
    }
    const version = ((await prisma.planPrice.aggregate({ where: { planId: plan.id, interval: item.interval }, _max: { version: true } }))._max.version ?? 0) + 1;
    const price = await prisma.planPrice.create({ data: {
      planId: plan.id, version, interval: item.interval, currency: "INR", amountMinor: item.amountMinor,
      isApproved: true, razorpayPlanId: providerPlanId, effectiveFrom: new Date(Date.now() - 60_000),
    } });
    prices.set(`${item.code}:${item.interval}`, { id: price.id, amountMinor: item.amountMinor });
  }
  const currentPrice = prices.get("BASIC:MONTH")!;
  const periodStart = new Date(Date.now() - 5 * 86_400_000);
  const periodEnd = new Date(Date.now() + 25 * 86_400_000);
  const providerSubscriptionId = `sub_phase31_reconciled_${tag}`;
  const subscription = await prisma.organizationSubscription.create({ data: {
    organizationId: organization.id,
    billingCustomerId: billingCustomer.id,
    planPriceId: currentPrice.id,
    status: "ACTIVE",
    idempotencyKey: `phase31-reconciled-sub-${tag}`,
    razorpaySubscriptionId: providerSubscriptionId,
    currentPeriodStart: periodStart,
    currentPeriodEnd: periodEnd,
  } });
  await prisma.paymentTransaction.create({ data: {
    organizationId: organization.id,
    subscriptionId: subscription.id,
    idempotencyKey: `phase31-reconciled-payment-${tag}`,
    razorpayPaymentId: `pay_phase31_reconciled_${tag}`,
    amountMinor: currentPrice.amountMinor,
    currency: "INR",
    status: "SUCCEEDED",
    providerCreatedAt: new Date(periodStart.getTime() + 1_000),
    providerPayload: { status: "captured", method: "card", subscription_id: providerSubscriptionId },
  } });
  await prisma.billingProviderOperation.create({ data: {
    organizationId: organization.id,
    operationType: "SUBSCRIPTION_CANCEL",
    idempotencyKey: `phase31-reconciled-cancel-${tag}`,
    providerMode: "RAZORPAY_TEST",
    requestFingerprint: `phase31-reconciled-${tag}`,
    state: "RECONCILIATION_REQUIRED",
    reconciliationStatus: "OPERATOR_REQUIRED",
  } });
  fixture.phase31ReconciledBuyer = { organization: { id: organization.id, slug: organization.slug }, account: buyerAccount };
}

await writeFile(fixturePath, JSON.stringify(fixture, null, 2), { mode: 0o600 });
await prisma.$disconnect();
process.stdout.write(process.env.BIDMI_PHASE31_ONLY_GROUP === "automatic-upgrade-demo"
  ? "Seeded disposable automatic-upgrade demonstration fixtures; no provider or payment operation was run.\n"
  : "Seeded a disposable synthetic trial tenant and approved test-only annual plan fixture.\n");
