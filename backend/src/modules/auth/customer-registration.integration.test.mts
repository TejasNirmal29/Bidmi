import assert from "node:assert/strict";
import test from "node:test";
import crypto from "node:crypto";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { resolveOrgPlanContext } from "@/lib/orgContext.mts";
import { CustomerRegistrationService } from "./customer-registration.mts";
import { processEmailOutboxBatch } from "@/modules/notification/email-outbox.mts";

test("verified registration persists one owner, a Basic trial and full plan entitlements on the disposable database", async () => {
  const previousEnabled = process.env.CUSTOMER_REGISTRATION_ENABLED;
  const previousOutboxEnabled = process.env.EMAIL_OUTBOX_ENABLED;
  process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
  process.env.EMAIL_OUTBOX_ENABLED = "true";
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  const email = `phase28-${suffix}@example.invalid`;
  const slug = `phase28-${suffix}`;
  const service = new CustomerRegistrationService();

  try {
    const placeholderPlan = await prisma.plan.findUnique({ where: { code: "ONBOARDING_PENDING" } });
    assert.ok(placeholderPlan);
    const existingOrganization = await prisma.organization.create({
      data: { name: "Existing account organization", planId: placeholderPlan.id, billingEnforced: true },
    });
    await prisma.user.create({
      data: { email, name: "Existing account", passwordHash: "synthetic-hash", role: "BUYER", buyerPermission: "PROCUREMENT_ADMIN", organizationId: existingOrganization.id },
    });

    await service.start({
      name: "Phase 28 Synthetic Owner",
      email,
      password: "StrongPhase28Pass1!",
      organizationName: "Phase 28 Synthetic Organization",
      companyType: "Private Limited",
    });
    const queued = await prisma.emailOutbox.findFirst({ where: { recipient: email, template: "REGISTRATION_VERIFICATION" }, orderBy: { createdAt: "desc" } });
    assert.ok(queued);
    let delivered: any;
    const batch = await processEmailOutboxBatch(async (message) => { delivered = message; }, 10, prisma, { idempotencyKeys: [queued.idempotencyKey] });
    assert.equal(batch.sent, 1);
    assert.equal((await prisma.emailOutbox.findUnique({ where: { id: queued.id } }))?.status, "SENT");
    const verificationToken = new URL(String((delivered.payload as any).verificationUrl)).hash.slice("#token=".length);
    assert.match(verificationToken, /^[a-f0-9]{64}$/);
    assert.equal(await prisma.customerRegistration.count({ where: { email, organizationId: { not: null } } }), 0);

    const result = await service.verify(verificationToken);
    assert.equal(result.completed, true);
    assert.ok(result.organizationId);

    const organization = await prisma.organization.findUnique({
      where: { id: result.organizationId! },
      include: { users: true, billingCustomer: true, plan: true, billingSubscriptions: true },
    });
    assert.ok(organization);
    assert.equal(organization.billingEnforced, true);
    assert.equal(organization.plan.code, "BASIC");
    assert.equal(organization.companyType, "Private Limited");
    assert.equal(organization.billingCustomer?.contactEmail, email);
    assert.equal(organization.users.length, 1);
    assert.equal(organization.users[0]?.email, email);
    assert.equal(organization.users[0]?.role, "BUYER");
    assert.equal(organization.users[0]?.buyerPermission, "PROCUREMENT_ADMIN");
    assert.equal(organization.users[0]?.organizationId, organization.id);
    assert.equal(organization.billingSubscriptions.length, 1);
    assert.equal(organization.billingSubscriptions[0]?.status, "TRIALING");
    assert.equal(organization.billingSubscriptions[0]?.razorpaySubscriptionId, null);
    const access = await resolveOrgPlanContext(organization.id);
    assert.equal(access.hasBillingAccess, true);
    assert.equal(access.planCode, "BASIC");
    assert.equal(access.features?.vendorPortal, true);
    assert.equal(access.features?.rfq, true);
    assert.equal(access.features?.bidSubmission, true);
    assert.equal(access.features?.negotiations, true);
    assert.equal(access.features?.budget, true);
    assert.equal(access.features?.purchaseOrders, true);
    assert.equal(access.features?.approvalWorkflow, true);
    assert.equal(access.features?.advancedAnalytics, true);
    assert.equal(access.features?.auditLogs, true);
    assert.equal(await prisma.notification.count({ where: { userId: organization.users[0]!.id, dedupeKey: `customer-onboarding:${organization.id}:welcome` } }), 1);
    const welcomeEmail = await prisma.emailOutbox.findFirstOrThrow({ where: { organizationId: organization.id, template: "BASIC_TRIAL_WELCOME" } });
    const welcomePayload = welcomeEmail.payload as { organizationName?: string; trialEndsAt?: string; employeeLimit?: number; administratorLimit?: number; monthlyRfqLimit?: number };
    assert.equal(welcomePayload.organizationName, "Phase 28 Synthetic Organization");
    assert.equal(welcomePayload.trialEndsAt, organization.billingSubscriptions[0]?.trialEndsAt?.toISOString());
    assert.equal(welcomePayload.employeeLimit, organization.plan.maxEmployees);
    assert.equal(welcomePayload.administratorLimit, organization.plan.maxSuperAdmins);
    assert.equal(welcomePayload.monthlyRfqLimit, organization.plan.monthlyBidLimit);
    const welcomeDelivery = await processEmailOutboxBatch(async (item) => {
      assert.equal(item.template, "BASIC_TRIAL_WELCOME");
      assert.equal(item.to, email);
      assert.equal((item.payload as typeof welcomePayload).trialEndsAt, welcomePayload.trialEndsAt);
    }, 10, prisma, { idempotencyKeys: [welcomeEmail.idempotencyKey] });
    assert.equal(welcomeDelivery.sent, 1);
    assert.equal((await prisma.emailOutbox.findUniqueOrThrow({ where: { id: welcomeEmail.id } })).status, "SENT");

    const replay = await service.verify(verificationToken);
    assert.equal(replay.completed, true);
    assert.equal(await prisma.organization.count({ where: { id: result.organizationId! } }), 1);
    assert.equal(await prisma.user.count({ where: { email } }), 2);
  } finally {
    if (previousEnabled === undefined) delete process.env.CUSTOMER_REGISTRATION_ENABLED;
    else process.env.CUSTOMER_REGISTRATION_ENABLED = previousEnabled;
    if (previousOutboxEnabled === undefined) delete process.env.EMAIL_OUTBOX_ENABLED;
    else process.env.EMAIL_OUTBOX_ENABLED = previousOutboxEnabled;
  }
});

test("the built-in Basic trial starts only at verification without approvals or Razorpay configuration", async () => {
  const names = ["CUSTOMER_REGISTRATION_ENABLED", "EMAIL_OUTBOX_ENABLED", "BILLING_COMMERCIAL_POLICY_JSON", "BILLING_TRIAL_CATALOG_ENABLED", "BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED", "BILLING_MODE", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"] as const;
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  const email = `trial-${suffix}@example.invalid`;
  const slug = `trial-${suffix}`;
  process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
  process.env.EMAIL_OUTBOX_ENABLED = "true";
  delete process.env.BILLING_COMMERCIAL_POLICY_JSON;
  process.env.BILLING_TRIAL_CATALOG_ENABLED = "false";
  process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED = "false";
  process.env.BILLING_MODE = "disabled";
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  try {
    const basic = await prisma.plan.findUniqueOrThrow({ where: { code: "BASIC" } });
    await prisma.planPrice.deleteMany({ where: { planId: basic.id } });
    assert.equal(await prisma.planPrice.count({ where: { planId: basic.id, isApproved: true, amountMinor: { not: null }, effectiveFrom: { lte: new Date() }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: new Date() } }] } }), 0, "the trial workflow must not rely on approved paid prices");
    const service = new CustomerRegistrationService();
    await service.start({ name: "Synthetic Trial Buyer", email, password: "StrongTrialPass1!", organizationName: "Synthetic Trial Org" });
    assert.equal(await prisma.customerRegistration.count({ where: { email, organizationId: { not: null } } }), 0, "trial must not start before email verification");
    const outbox = await prisma.emailOutbox.findFirstOrThrow({ where: { recipient: email, template: "REGISTRATION_VERIFICATION" }, orderBy: { createdAt: "desc" } });
    let message: any;
    await processEmailOutboxBatch(async (item) => { message = item; }, 1, prisma, { idempotencyKeys: [outbox.idempotencyKey] });
    const token = new URL(String(message.payload.verificationUrl)).hash.slice("#token=".length);
    const verified = await service.verify(token);
    assert.equal(verified.trialActivationState, "TRIAL_ACTIVATED");
    const organization = await prisma.organization.findUniqueOrThrow({ where: { id: verified.organizationId! }, include: { plan: true, billingSubscriptions: true } });
    assert.equal(organization.plan.code, "BASIC");
    assert.equal(organization.billingSubscriptions.length, 1);
    const subscription = organization.billingSubscriptions[0]!;
    assert.equal(subscription.status, "TRIALING");
    assert.equal(subscription.planPriceId, null);
    assert.ok(subscription.trialCatalogEntryId);
    assert.equal(subscription.trialEndsAt!.getTime() - subscription.currentPeriodStart!.getTime(), 30 * 86_400_000);
    const welcome = await prisma.emailOutbox.findFirstOrThrow({ where: { organizationId: organization.id, template: "BASIC_TRIAL_WELCOME" } });
    const welcomePayload = welcome.payload as { trialStartsAt?: string; trialEndsAt?: string; durationDays?: number; employeeLimit?: number; administratorLimit?: number; monthlyRfqLimit?: number; paymentMethodRequired?: boolean; automaticCharge?: boolean };
    assert.equal(welcomePayload.trialStartsAt, subscription.currentPeriodStart!.toISOString());
    assert.equal(welcomePayload.trialEndsAt, subscription.trialEndsAt!.toISOString());
    assert.equal(welcomePayload.durationDays, 30);
    assert.equal(welcomePayload.employeeLimit, basic.maxEmployees);
    assert.equal(welcomePayload.administratorLimit, basic.maxSuperAdmins);
    assert.equal(welcomePayload.monthlyRfqLimit, basic.monthlyBidLimit);
    assert.equal(welcomePayload.paymentMethodRequired, false);
    assert.equal(welcomePayload.automaticCharge, false);
    const welcomeDelivery = await processEmailOutboxBatch(async (item) => {
      assert.equal(item.template, "BASIC_TRIAL_WELCOME");
      assert.equal(item.to, email);
      assert.equal((item.payload as typeof welcomePayload).trialEndsAt, subscription.trialEndsAt!.toISOString());
    }, 10, prisma, { idempotencyKeys: [welcome.idempotencyKey] });
    assert.equal(welcomeDelivery.sent, 1);
    assert.equal((await prisma.emailOutbox.findUniqueOrThrow({ where: { id: welcome.id } })).status, "SENT");
    assert.equal(await prisma.paymentTransaction.count({ where: { organizationId: organization.id } }), 0);
    assert.equal(await prisma.billingAuditLog.count({ where: { organizationId: organization.id, action: "CORE_TRIAL_ENROLLED" } }), 1);
    const replay = await service.verify(token);
    assert.equal(replay.trialActivationState, "TRIAL_ALREADY_CONSUMED");
    assert.equal(await prisma.organizationSubscription.count({ where: { organizationId: organization.id } }), 1);
    assert.equal((await prisma.organizationSubscription.findFirstOrThrow({ where: { organizationId: organization.id } })).trialEndsAt!.getTime(), subscription.trialEndsAt!.getTime());
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});
