import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool } from "pg";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { resolveOrgPlanContext } from "@/lib/orgContext.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { assertCanAddEmployee, assertCanAddSuperAdmin, getEffectiveMonthlyBidWindow, getPlanUsage } from "@/lib/planLimits.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "@/modules/billing/domain/commercial-policy.fixture.mts";
import { PrismaBillingRepository } from "@/modules/billing/repositories/billing.repository.mts";
import { CustomerBillingService } from "@/modules/billing/services/customer-billing.service.mts";
import { CoreCheckoutService } from "@/modules/billing/services/core-checkout.service.mts";
import platformService from "@/modules/platform/service.mts";
import { isAvailableWithoutEntitlement } from "@/lib/billing-access-route.mts";

const pool = process.env.BILLING_TEST_DATABASE_URL ? new Pool({ connectionString: process.env.BILLING_TEST_DATABASE_URL }) : undefined;
after(async () => { await pool?.end(); });

async function ensureCatalogPlans() {
  const now = new Date();
  const plans = [
    { code: "BASIC", name: "Basic", sortOrder: 1, maxEmployees: 2, maxSuperAdmins: 1, monthlyBidLimit: 250, amountMonth: 1180000, amountYear: 14160000 },
    { code: "BUSINESS", name: "Business", sortOrder: 2, maxEmployees: 5, maxSuperAdmins: 2, monthlyBidLimit: 500, amountMonth: 2360000, amountYear: 28320000 },
    { code: "ENTERPRISE", name: "Enterprise", sortOrder: 3, maxEmployees: null, maxSuperAdmins: null, monthlyBidLimit: null, amountMonth: 3540000, amountYear: 42480000 },
  ] as const;

  const ids: Record<string, { planId: string; monthPriceId: string; yearPriceId: string; rzpMonth: string; rzpYear: string }> = {};
  for (const spec of plans) {
    const existing = await prisma.plan.findUnique({ where: { code: spec.code } });
    const plan = existing ?? await prisma.plan.create({
      data: {
        code: spec.code,
        name: spec.name,
        sortOrder: spec.sortOrder,
        maxEmployees: spec.maxEmployees,
        maxSuperAdmins: spec.maxSuperAdmins,
        monthlyBidLimit: spec.monthlyBidLimit,
        isActive: true,
        isInternal: false,
        publicationStatus: "PUBLIC",
        isDefault: spec.code === "BASIC",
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
      },
    });
    const rzpMonth = `plan_test_${spec.code.toLowerCase()}_m`;
    const rzpYear = `plan_test_${spec.code.toLowerCase()}_y`;
    const existingMonth = await prisma.planPrice.findFirst({ where: { planId: plan.id, interval: "MONTH" }, orderBy: { version: "desc" } });
    const monthPrice = existingMonth
      ? await prisma.planPrice.update({
          where: { id: existingMonth.id },
          data: { amountMinor: spec.amountMonth, currency: "INR", razorpayPlanId: rzpMonth, isApproved: true, effectiveFrom: new Date(now.getTime() - 86_400_000), effectiveUntil: null },
        })
      : await prisma.planPrice.create({
          data: {
            planId: plan.id,
            interval: "MONTH",
            currency: "INR",
            amountMinor: spec.amountMonth,
            razorpayPlanId: rzpMonth,
            isApproved: true,
            effectiveFrom: new Date(now.getTime() - 86_400_000),
          },
        });
    const existingYear = await prisma.planPrice.findFirst({ where: { planId: plan.id, interval: "YEAR" }, orderBy: { version: "desc" } });
    const yearPrice = existingYear
      ? await prisma.planPrice.update({
          where: { id: existingYear.id },
          data: { amountMinor: spec.amountYear, currency: "INR", razorpayPlanId: rzpYear, isApproved: true, effectiveFrom: new Date(now.getTime() - 86_400_000), effectiveUntil: null },
        })
      : await prisma.planPrice.create({
          data: {
            planId: plan.id,
            interval: "YEAR",
            currency: "INR",
            amountMinor: spec.amountYear,
            razorpayPlanId: rzpYear,
            isApproved: true,
            effectiveFrom: new Date(now.getTime() - 86_400_000),
          },
        });
    ids[spec.code] = {
      planId: plan.id,
      monthPriceId: monthPrice.id,
      yearPriceId: yearPrice.id,
      rzpMonth: monthPrice.razorpayPlanId ?? rzpMonth,
      rzpYear: yearPrice.razorpayPlanId ?? rzpYear,
    };
  }
  return ids;
}

function testCommercialPolicy(catalog: Awaited<ReturnType<typeof ensureCatalogPlans>>) {
  return {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [
      { planCode: "BASIC", interval: "MONTH" as const, currency: "INR", amountMinor: 1180000, razorpayPlanId: catalog.BASIC!.rzpMonth, approved: true, approvalRef: "ref" },
      { planCode: "BASIC", interval: "YEAR" as const, currency: "INR", amountMinor: 14160000, razorpayPlanId: catalog.BASIC!.rzpYear, approved: true, approvalRef: "ref" },
      { planCode: "BUSINESS", interval: "MONTH" as const, currency: "INR", amountMinor: 2360000, razorpayPlanId: catalog.BUSINESS!.rzpMonth, approved: true, approvalRef: "ref" },
      { planCode: "BUSINESS", interval: "YEAR" as const, currency: "INR", amountMinor: 28320000, razorpayPlanId: catalog.BUSINESS!.rzpYear, approved: true, approvalRef: "ref" },
      { planCode: "ENTERPRISE", interval: "MONTH" as const, currency: "INR", amountMinor: 3540000, razorpayPlanId: catalog.ENTERPRISE!.rzpMonth, approved: true, approvalRef: "ref" },
      { planCode: "ENTERPRISE", interval: "YEAR" as const, currency: "INR", amountMinor: 42480000, razorpayPlanId: catalog.ENTERPRISE!.rzpYear, approved: true, approvalRef: "ref" },
    ],
  };
}

test("Pillar 1, 2 & 3: assigned Razorpay price, manual grant, stale expiry, post-expiry over-limit Basic checkout & quota enforcement", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
  assert.ok(pool);
  const priorPolicy = process.env.BILLING_COMMERCIAL_POLICY_JSON;
  const priorBridge = process.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED;
  const catalog = await ensureCatalogPlans();
  const policy = testCommercialPolicy(catalog);
  process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policy);
  process.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED = "true";
  let platformAdminId: string | undefined;

  try {
    // 1. Pillar 2: Platform Admin assigns paid Razorpay plan price -> org is billing-only and locked to assigned plan/interval
    const suffix = randomUUID().slice(0, 8);
    const platformAdmin = await prisma.user.create({
      data: {
        email: `platform-${suffix}@example.invalid`,
        name: "Platform Admin",
        passwordHash: "x",
        role: "PLATFORM_SUPER_ADMIN",
        isActive: true,
      },
    });
    platformAdminId = platformAdmin.id;
    const created = await platformService.createOrganization({
      name: `Pillar Test ${suffix}`,
      slug: `pillar-${suffix}`,
      status: "ACTIVE",
      planCode: "BUSINESS",
      planPriceId: catalog.BUSINESS!.yearPriceId,
      planAssignmentReason: "Assigned paid Business Yearly",
      adminName: "Org Admin",
      adminEmail: `admin-${suffix}@example.invalid`,
      adminPassword: "Password@123",
    }, { sub: platformAdmin.id, role: "PLATFORM_SUPER_ADMIN" } as never);
    assert.ok(created);
    assert.equal(created.platformAccessUntil, null);
    assert.equal(created.billingEnforced, true);

    const unpaidCtx = await resolveOrgPlanContext(created.id);
    assert.equal(unpaidCtx.hasBillingAccess, false);
    assert.equal(isAvailableWithoutEntitlement({ originalUrl: "/api/v1/feedback", method: "POST" }), true);
    assert.equal(isAvailableWithoutEntitlement({ originalUrl: "/api/v1/feedback", method: "GET" }), false);
    assert.equal(isAvailableWithoutEntitlement({ originalUrl: "/api/v1/bid/rfqs", method: "GET" }), false);

    const repo = new PrismaBillingRepository();
    const billingService = new CustomerBillingService(undefined, {
      ...process.env,
      BILLING_MODE: "test",
      BILLING_PROVIDER_MODE: "razorpay_test",
      RAZORPAY_KEY_ID: "rzp_test_pillar",
      RAZORPAY_KEY_SECRET: "secret_pillar",
      BILLING_ENTITLEMENT_BRIDGE_ENABLED: "true",
      BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify(policy),
    } as NodeJS.ProcessEnv);

    const assignedPlans = await billingService.listPlans(created.id);
    assert.deepEqual(assignedPlans.plans.map((p) => p.code), ["BUSINESS"]);
    assert.deepEqual(assignedPlans.plans[0]!.prices.map((p) => p.interval), ["YEAR"]);

    const adminUser = await prisma.user.findFirstOrThrow({ where: { organizationId: created.id } });
    const checkout = new CoreCheckoutService(
      repo,
      policy,
      "razorpay_test",
      true,
      "ref",
      "rzp_test_pillar",
      {
        createSubscription: async () => ({ operationId: randomUUID(), subscriptionId: `sub_${randomUUID().replaceAll("-", "").slice(0, 12)}`, status: "created", replayed: false }),
      },
      true,
      async () => true,
      true,
    );

    // Tampered plan/interval must be rejected
    await assert.rejects(
      () => checkout.createCheckout({
        actor: { sub: adminUser.id, actorType: "BUYER", organizationId: created.id, buyerPermission: "PROCUREMENT_ADMIN" },
        planCode: "BASIC",
        interval: "MONTH",
        idempotencyKey: `tamper-${suffix}`,
      }),
      (err: unknown) => err instanceof Error && err.message.includes("assigned BUSINESS YEAR"),
    );

    // Exact assigned plan/interval succeeds
    const started = await checkout.createCheckout({
      actor: { sub: adminUser.id, actorType: "BUYER", organizationId: created.id, buyerPermission: "PROCUREMENT_ADMIN" },
      planCode: "BUSINESS",
      interval: "YEAR",
      idempotencyKey: `exact-${suffix}`,
    });
    assert.equal(started.status, "PENDING_AUTHORIZATION");

    // 2. Pillar 1 & 3: Simulate active BUSINESS subscription with 4 employees & 2 admins, then stale expiry -> downgrade to BASIC
    const now = new Date();
    const bizSub = await prisma.organizationSubscription.findFirstOrThrow({ where: { organizationId: created.id } });
    await prisma.organizationSubscription.update({
      where: { id: bizSub.id },
      data: {
        status: "ACTIVE",
        currentPeriodStart: new Date(now.getTime() - 40 * 86_400_000),
        currentPeriodEnd: new Date(now.getTime() - 5 * 86_400_000), // elapsed, stale ACTIVE status!
      },
    });
    await prisma.paymentTransaction.create({
      data: {
        organizationId: created.id,
        subscriptionId: bizSub.id,
        idempotencyKey: `pay-biz-${suffix}`,
        razorpayPaymentId: `pay_biz_${suffix}`,
        amountMinor: 28320000,
        currency: "INR",
        status: "SUCCEEDED",
        providerCreatedAt: new Date(now.getTime() - 40 * 86_400_000),
      },
    });

    // Add 2nd super-admin and 4 employees while thinking about over-limit Business org
    await prisma.user.create({
      data: { email: `admin2-${suffix}@example.invalid`, name: "Admin 2", passwordHash: "x", role: "BUYER", buyerPermission: "PROCUREMENT_ADMIN", organizationId: created.id, isActive: true },
    });
    for (let i = 0; i < 4; i++) {
      await prisma.user.create({
        data: { email: `emp-${i}-${suffix}@example.invalid`, name: `Emp ${i}`, passwordHash: "x", role: "BUYER", buyerPermission: "PROCUREMENT_STAFF", organizationId: created.id, isActive: true },
      });
    }

    // Stale expired subscription unlocks all public plans in listPlans and allows Platform preflight without forcePlanOverride
    const expiredPlans = await billingService.listPlans(created.id);
    assert.deepEqual(expiredPlans.plans.map((p) => p.code), ["BASIC", "BUSINESS", "ENTERPRISE"]);

    const preflightExpired = await platformService.preflightOrganizationPlanAssignment(created.id, {
      planCode: "BASIC",
      planPriceId: catalog.BASIC!.monthPriceId,
      planAssignmentReason: "Downgrade after expiry",
    });
    assert.equal(preflightExpired.hasActiveSubscription, false);

    // Buyer checks out BASIC Monthly AFTER stale expiry even though 4 employees > 2 and 2 admins > 1!
    const basicCheckout = await checkout.createCheckout({
      actor: { sub: adminUser.id, actorType: "BUYER", organizationId: created.id, buyerPermission: "PROCUREMENT_ADMIN" },
      planCode: "BASIC",
      interval: "MONTH",
      idempotencyKey: `downgrade-basic-${suffix}`,
    });
    assert.equal(basicCheckout.status, "PENDING_AUTHORIZATION");

    // Existing 4 employees & 2 admins must be preserved (never deleted/deactivated)
    assert.equal(await prisma.user.count({ where: { organizationId: created.id, role: "BUYER", isActive: true, buyerPermission: "PROCUREMENT_ADMIN" } }), 2);
    assert.equal(await prisma.user.count({ where: { organizationId: created.id, role: "BUYER", isActive: true, buyerPermission: { not: "PROCUREMENT_ADMIN" } } }), 4);

    // Activate BASIC subscription with verified payment -> limits enforced & monthly bid window starts at new cycle
    const basicSub = await prisma.organizationSubscription.findFirstOrThrow({
      where: { organizationId: created.id, planPriceId: catalog.BASIC!.monthPriceId },
    });
    const newStart = new Date(now.getTime() - 60_000);
    await prisma.organizationSubscription.update({
      where: { id: basicSub.id },
      data: { status: "ACTIVE", currentPeriodStart: newStart, currentPeriodEnd: new Date(now.getTime() + 30 * 86_400_000) },
    });
    await prisma.paymentTransaction.create({
      data: {
        organizationId: created.id,
        subscriptionId: basicSub.id,
        idempotencyKey: `pay-basic-${suffix}`,
        razorpayPaymentId: `pay_basic_${suffix}`,
        amountMinor: 1180000,
        currency: "INR",
        status: "SUCCEEDED",
        providerCreatedAt: newStart,
      },
    });

    const activeBasicCtx = await resolveOrgPlanContext(created.id);
    assert.equal(activeBasicCtx.hasBillingAccess, true);
    assert.equal(activeBasicCtx.planCode, "BASIC");

    const usageAfter = await getPlanUsage(created.id);
    assert.equal(usageAfter.plan.code, "BASIC");
    assert.equal(usageAfter.usage.employees, 4);
    assert.equal(usageAfter.usage.superAdmins, 2);
    assert.equal(usageAfter.plan.limits.maxEmployees, 2);
    assert.equal(usageAfter.plan.limits.maxSuperAdmins, 1);

    // Adding new employee or super-admin is blocked while over-limit
    await assert.rejects(() => assertCanAddEmployee(created.id), (err: unknown) => err instanceof AppError && err.statusCode === 403);
    await assert.rejects(() => assertCanAddSuperAdmin(created.id), (err: unknown) => err instanceof AppError && err.statusCode === 403);

    // Monthly bid window starts at new BASIC period start
    const window = await getEffectiveMonthlyBidWindow(created.id, now);
    assert.equal(window.windowStart.getTime(), newStart.getTime());

    // 3. Pillar 2: Platform Admin override requires forcePlanOverride when active subscription exists
    await assert.rejects(
      () => platformService.preflightOrganizationPlanAssignment(created.id, {
        planCode: "ENTERPRISE",
        planPriceId: null,
        planAssignmentReason: "Manual override check",
        forcePlanOverride: false,
      }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409,
    );
  } finally {
    // The bootstrap integration test asserts a globally empty platform-admin
    // slot. Keep this fixture from leaking an active platform identity into
    // later tests that share the disposable database.
    if (platformAdminId) await prisma.user.updateMany({ where: { id: platformAdminId }, data: { isActive: false } });
    if (priorPolicy === undefined) delete process.env.BILLING_COMMERCIAL_POLICY_JSON;
    else process.env.BILLING_COMMERCIAL_POLICY_JSON = priorPolicy;
    if (priorBridge === undefined) delete process.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED;
    else process.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED = priorBridge;
  }
});
