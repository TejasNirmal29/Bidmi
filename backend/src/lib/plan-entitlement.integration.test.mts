import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool } from "pg";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { resolveOrgPlanContext } from "@/lib/orgContext.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { assertAndConsumeMonthlyBidQuota, assertCanAddEmployee, assertCanAddSuperAdmin, assertCanAddVendor, assertFeature, getKolkataMonthWindow, getPlanUsage, loadOrgWithPlan, reserveStorageBytes, withOrgQuotaLock } from "@/lib/planLimits.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "@/modules/billing/domain/commercial-policy.fixture.mts";
import { organizationCanReceiveClosingReminders } from "@/jobs/closingReminder.entitlement.mts";
import { assertPoBrandingEntitlements } from "@/modules/options/branding-entitlement.mts";
import { runWithOrganization } from "@/lib/orgAls.mts";

// This file runs only inside the fresh disposable test harness. Auth service
// imports JWT helpers at module load, so provide an ephemeral test-only secret.
process.env.JWT_SECRET = `disposable-entitlement-${randomUUID()}`;
const { authService } = await import("@/modules/auth/service.mts");

const pool = process.env.BILLING_TEST_DATABASE_URL ? new Pool({ connectionString: process.env.BILLING_TEST_DATABASE_URL }) : undefined;
after(async () => { await pool?.end(); });

async function createOrg(input: { enforced: boolean; basePurchaseOrders: boolean; effectivePurchaseOrders?: boolean; baseReminders?: boolean; effectiveReminders?: boolean; maxEmployees: number; maxAdmins?: number; storageMb?: number | null; baseMaxEmployees?: number; maxVendors?: number; baseMaxVendors?: number }) {
  assert.ok(pool);
  const id = randomUUID(); const basePlanId = randomUUID(); const paidPlanId = randomUUID();
  const customerId = randomUUID(); const priceId = randomUUID(); const subscriptionId = randomUUID();
  const suffix = randomUUID().replaceAll("-", ""); const now = new Date();
  const baseCode = `BASE_${suffix}`; const paidCode = `PAID_${suffix}`;
  await pool.query(`INSERT INTO plans (id,code,name,"maxEmployees","maxSuperAdmins","maxVendors","storageMb","featurePurchaseOrders","featureReminders","updatedAt") VALUES ($1,$2,'Base test',$3,0,$4,NULL,$5,$6,$7),($8,$9,'Paid test',$10,$11,$12,$13,$14,$15,$7)`, [basePlanId, baseCode, input.baseMaxEmployees ?? 0, input.baseMaxVendors ?? null, input.basePurchaseOrders, input.baseReminders ?? true, now, paidPlanId, paidCode, input.maxEmployees, input.maxAdmins ?? null, input.maxVendors ?? null, input.storageMb ?? null, input.effectivePurchaseOrders ?? true, input.effectiveReminders ?? true]);
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","billingEnforced","updatedAt") VALUES ($1,'Entitlement test',$2,$3,$4,$5)`, [id, `entitlement-${suffix}`, basePlanId, input.enforced, now]);
  if (!input.enforced) return { id, basePlanId, baseCode, paidPlanId, paidCode, subscriptionId: null as string | null };

  await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [customerId, id, now]);
  const priceEffectiveFrom = new Date(now.getTime() - 60_000);
  await prisma.planPrice.create({ data: { id: priceId, planId: paidPlanId, interval: "MONTH", currency: "INR", amountMinor: 1000, isApproved: true, razorpayPlanId: `plan_test_${suffix}`, effectiveFrom: priceEffectiveFrom } });
  await prisma.organizationSubscription.create({ data: { id: subscriptionId, organizationId: id, billingCustomerId: customerId, planPriceId: priceId, idempotencyKey: `entitlement-${suffix}`, razorpaySubscriptionId: `sub_${suffix}`, status: "ACTIVE", currentPeriodStart: new Date(now.getTime() - 86_400_000), currentPeriodEnd: new Date(now.getTime() + 30 * 86_400_000) } });
  await prisma.paymentTransaction.create({ data: { id: randomUUID(), organizationId: id, subscriptionId, idempotencyKey: `paid-${suffix}`, razorpayPaymentId: `pay_${suffix}`, amountMinor: 1000, currency: "INR", status: "SUCCEEDED", providerCreatedAt: now, createdAt: now } });
  return { id, basePlanId, baseCode, paidPlanId, paidCode, subscriptionId, priceId };
}

function policyFor(planCode: string, planId: string) {
  return {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [{ ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode, amountMinor: 1000, razorpayPlanId: planId }],
  };
}

async function createBuyer(organizationId: string, buyerPermission: "PROCUREMENT_ADMIN" | "PROCUREMENT_STAFF") {
  const suffix = randomUUID().replaceAll("-", "");
  return prisma.user.create({ data: {
    email: `quota-role-${suffix}@example.invalid`,
    name: "Quota role fixture",
    passwordHash: "not-a-login-secret",
    role: "BUYER",
    buyerPermission,
    organizationId,
    isActive: true,
  } });
}

test("enforced feature and quota checks use the verified subscription plan while legacy tenants keep their assigned plan", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
  assert.ok(pool);
  const priorPolicy = process.env.BILLING_COMMERCIAL_POLICY_JSON;
  const paid = await createOrg({ enforced: true, basePurchaseOrders: false, effectivePurchaseOrders: true, maxEmployees: 1 });
  const legacy = await createOrg({ enforced: false, basePurchaseOrders: false, maxEmployees: 0 });
  try {
    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(paid.paidCode, `plan_test_${paid.paidCode.slice(5)}`));
    const effective = await resolveOrgPlanContext(paid.id);
    assert.equal(effective.hasBillingAccess, true);
    assert.equal(effective.planCode, paid.paidCode);
    assert.equal(effective.features?.purchaseOrders, true);
    await assertFeature(paid.id, "purchaseOrders");
    await assert.rejects(() => assertFeature(paid.id, "whiteLabel"), (error: unknown) => error instanceof AppError && error.statusCode === 403);

    const attempts = await Promise.allSettled([0, 1].map((index) => withOrgQuotaLock(paid.id, "employees", async () => {
      await assertCanAddEmployee(paid.id);
      await prisma.user.create({ data: {
        email: `quota-${index}-${randomUUID().slice(0, 8)}@example.invalid`,
        name: `Quota member ${index}`,
        passwordHash: "not-a-login-secret",
        role: "BUYER",
        organizationId: paid.id,
      } });
    })));
    assert.equal(attempts.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(attempts.filter((result) => result.status === "rejected").length, 1);
    assert.equal(await prisma.user.count({ where: { organizationId: paid.id, role: "BUYER", isActive: true, buyerPermission: { not: "PROCUREMENT_ADMIN" } } }), 1);

    const legacyPlan = await loadOrgWithPlan(legacy.id);
    assert.equal(legacyPlan.plan.code, legacy.baseCode);
    assert.equal(await resolveOrgPlanContext(legacy.id).then((context) => context.hasBillingAccess), true);
  } finally {
    if (priorPolicy === undefined) delete process.env.BILLING_COMMERCIAL_POLICY_JSON;
    else process.env.BILLING_COMMERCIAL_POLICY_JSON = priorPolicy;
  }
});

test("enforced canceled, expired and delinquent subscriptions do not pass feature or quota guards", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
  assert.ok(pool);
  const priorPolicy = process.env.BILLING_COMMERCIAL_POLICY_JSON;
  const fixture = await createOrg({ enforced: true, basePurchaseOrders: true, maxEmployees: 3 });
  try {
    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(fixture.paidCode, `plan_test_${fixture.paidCode.slice(5)}`));
    assert.ok(fixture.subscriptionId);
    for (const status of ["PAST_DUE", "CANCELED", "EXPIRED"] as const) {
      const expiredAt = new Date(Date.now() - 10 * 86_400_000);
      await pool.query(`UPDATE organization_subscriptions SET status=$2,"currentPeriodStart"=$3,"currentPeriodEnd"=$3 WHERE id=$1`, [fixture.subscriptionId, status, expiredAt]);
      await assert.rejects(() => assertFeature(fixture.id, "purchaseOrders"), (error: unknown) => error instanceof AppError && error.statusCode === 402);
      await assert.rejects(() => assertCanAddEmployee(fixture.id), (error: unknown) => error instanceof AppError && error.statusCode === 402);
      await assert.rejects(() => getPlanUsage(fixture.id), (error: unknown) => error instanceof AppError && error.statusCode === 402);
      const billingUsage = await getPlanUsage(fixture.id, { billingOnlyRead: true });
      assert.equal(billingUsage.usage.employees, 0, "Billing can read usage while workspace quota guards stay closed");
    }
  } finally {
    if (priorPolicy === undefined) delete process.env.BILLING_COMMERCIAL_POLICY_JSON;
    else process.env.BILLING_COMMERCIAL_POLICY_JSON = priorPolicy;
  }
});

test("verified paid plan applies its configured features and quotas without rewriting the organization plan", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
  assert.ok(pool);
  const priorPolicy = process.env.BILLING_COMMERCIAL_POLICY_JSON;
  const fixture = await createOrg({
    enforced: true,
    basePurchaseOrders: true,
    effectivePurchaseOrders: false,
    baseMaxEmployees: 100,
    baseMaxVendors: 1000,
    maxEmployees: 3,
    maxVendors: 25,
  });
  await prisma.organization.update({ where: { id: fixture.id }, data: { entitlementPolicyVersion: "LEGACY_V1" } });
  try {
    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(fixture.paidCode, `plan_test_${fixture.paidCode.slice(5)}`));
    const resolved = await resolveOrgPlanContext(fixture.id);
    assert.equal(resolved.planCode, fixture.paidCode);
    assert.equal(resolved.features?.purchaseOrders, false);
    await assert.rejects(() => assertFeature(fixture.id, "purchaseOrders"),
      (error: unknown) => error instanceof AppError && error.statusCode === 403);

    const effective = await loadOrgWithPlan(fixture.id);
    assert.equal(effective.plan.code, fixture.paidCode);
    assert.equal(effective.plan.maxEmployees, 3);
    assert.equal(effective.plan.maxVendors, 25);

    for (let index = 0; index < 3; index += 1) {
      await prisma.user.create({ data: {
        email: `basic-quota-${index}-${randomUUID().slice(0, 8)}@example.invalid`,
        name: `Basic quota member ${index}`,
        passwordHash: "not-a-login-secret",
        role: "BUYER",
        organizationId: fixture.id,
      } });
    }
    await assert.rejects(() => assertCanAddEmployee(fixture.id), (error: unknown) => error instanceof AppError && error.statusCode === 403 && error.message.includes("currently 3"));

    for (let index = 0; index < 25; index += 1) {
      const vendorSuffix = randomUUID().slice(0, 8);
      await prisma.vendor.create({ data: {
        vendorCode: `BASIC-${vendorSuffix}`,
        organizationId: fixture.id,
        tradingName: `Basic quota vendor ${index}`,
        primaryEmail: `basic-vendor-${vendorSuffix}@example.invalid`,
      } });
    }
    await assert.rejects(() => assertCanAddVendor(fixture.id),
      (error: unknown) => error instanceof AppError && error.statusCode === 403 && error.message.includes("25 vendors"));

    const stored = await prisma.organization.findUniqueOrThrow({ where: { id: fixture.id }, select: { plan: { select: { code: true } } } });
    assert.equal(stored.plan.code, fixture.baseCode);
  } finally {
    if (priorPolicy === undefined) delete process.env.BILLING_COMMERCIAL_POLICY_JSON;
    else process.env.BILLING_COMMERCIAL_POLICY_JSON = priorPolicy;
  }
});

test("legacy reminder and branding checks follow the current plan policy", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
  assert.ok(pool);
  const priorPolicy = process.env.BILLING_COMMERCIAL_POLICY_JSON;
  const disabled = await createOrg({
    enforced: true,
    basePurchaseOrders: true,
    effectivePurchaseOrders: false,
    baseReminders: true,
    effectiveReminders: false,
    maxEmployees: 3,
  });
  const enabled = await createOrg({
    enforced: true,
    basePurchaseOrders: false,
    effectivePurchaseOrders: true,
    baseReminders: false,
    effectiveReminders: true,
    maxEmployees: 3,
  });
  await prisma.organization.updateMany({
    where: { id: { in: [disabled.id, enabled.id] } },
    data: { entitlementPolicyVersion: "LEGACY_V1" },
  });
  try {
    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(disabled.paidCode, `plan_test_${disabled.paidCode.slice(5)}`));
    assert.equal(await organizationCanReceiveClosingReminders(disabled.id), false);
    await assert.rejects(
      () => assertPoBrandingEntitlements(disabled.id, { companyLogoUrl: "/uploads/logo.png" }),
      (error: unknown) => error instanceof AppError && error.statusCode === 403,
    );

    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(enabled.paidCode, `plan_test_${enabled.paidCode.slice(5)}`));
    assert.equal(await organizationCanReceiveClosingReminders(enabled.id), true);
    await assertPoBrandingEntitlements(enabled.id, { poLetterheadUrl: "/uploads/letterhead.png" });
    await assertPoBrandingEntitlements(enabled.id, { companyLogoUrl: null, poFooterImageUrl: "" });
  } finally {
    if (priorPolicy === undefined) delete process.env.BILLING_COMMERCIAL_POLICY_JSON;
    else process.env.BILLING_COMMERCIAL_POLICY_JSON = priorPolicy;
  }
});

test("concurrent vendor creation and storage reservations are uncapped while admin quota rejects over-allocation", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
  assert.ok(pool);
  const priorPolicy = process.env.BILLING_COMMERCIAL_POLICY_JSON;
  const fixture = await createOrg({
    enforced: true,
    basePurchaseOrders: false,
    effectivePurchaseOrders: true,
    maxEmployees: 10,
    maxAdmins: 1,
    maxVendors: undefined,
    storageMb: 1,
  });
  await prisma.organization.update({
    where: { id: fixture.id },
    data: { entitlementPolicyVersion: "LEGACY_V1" },
  });
  try {
    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(fixture.paidCode, `plan_test_${fixture.paidCode.slice(5)}`));
    const vendorResults = await Promise.allSettled([0, 1].map((index) => withOrgQuotaLock(fixture.id, "vendors", async () => {
      await assertCanAddVendor(fixture.id);
      const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
      return prisma.vendor.create({ data: {
        vendorCode: `QUOTA-${index}-${suffix}`,
        organizationId: fixture.id,
        tradingName: `Quota vendor ${index}`,
        primaryEmail: `quota-vendor-${suffix}@example.invalid`,
      } });
    })));
    assert.equal(vendorResults.filter((result) => result.status === "fulfilled").length, 2);
    assert.equal(await prisma.vendor.count({ where: { organizationId: fixture.id, status: { not: "BLACKLISTED" } } }), 2);

    const adminResults = await Promise.allSettled([0, 1].map((index) => withOrgQuotaLock(fixture.id, "admins", async () => {
      await assertCanAddSuperAdmin(fixture.id);
      const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
      return prisma.user.create({ data: {
        email: `quota-admin-${index}-${suffix}@example.invalid`,
        name: `Quota admin ${index}`,
        passwordHash: "not-a-login-secret",
        role: "BUYER",
        buyerPermission: "PROCUREMENT_ADMIN",
        organizationId: fixture.id,
      } });
    })));
    assert.equal(adminResults.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(await prisma.user.count({ where: { organizationId: fixture.id, role: "BUYER", isActive: true, buyerPermission: "PROCUREMENT_ADMIN" } }), 1);

    const storageResults = await Promise.allSettled([
      reserveStorageBytes(fixture.id, 700_000),
      reserveStorageBytes(fixture.id, 700_000),
    ]);
    assert.equal(storageResults.filter((result) => result.status === "fulfilled").length, 2);
    const usage = await getPlanUsage(fixture.id);
    assert.equal(BigInt(usage.usage.storageUsedBytes), 1_400_000n);
    assert.equal(usage.usage.storageUsedMb, 1.335);
    assert.equal(usage.remaining.storageMb, null);
  } finally {
    if (priorPolicy === undefined) delete process.env.BILLING_COMMERCIAL_POLICY_JSON;
    else process.env.BILLING_COMMERCIAL_POLICY_JSON = priorPolicy;
  }
});

test("buyer role demotion, promotion, invitation, and concurrent transitions preserve both quotas", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
  assert.ok(pool);
  const priorPolicy = process.env.BILLING_COMMERCIAL_POLICY_JSON;
  const success = await createOrg({ enforced: true, basePurchaseOrders: false, maxEmployees: 2, maxAdmins: 3 });
  const exhausted = await createOrg({ enforced: true, basePurchaseOrders: false, maxEmployees: 1, maxAdmins: 3 });
  const concurrent = await createOrg({ enforced: true, basePurchaseOrders: false, maxEmployees: 1, maxAdmins: 3 });
  const lastAdmin = await createOrg({ enforced: true, basePurchaseOrders: false, maxEmployees: 2, maxAdmins: 2 });
  const promotion = await createOrg({ enforced: true, basePurchaseOrders: false, maxEmployees: 2, maxAdmins: 2 });
  const adminCap = await createOrg({ enforced: true, basePurchaseOrders: false, maxEmployees: 2, maxAdmins: 1 });
  try {
    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(success.paidCode, `plan_test_${success.paidCode.slice(5)}`));
    const successAdminA = await createBuyer(success.id, "PROCUREMENT_ADMIN");
    const successAdminActor = await createBuyer(success.id, "PROCUREMENT_ADMIN");
    await createBuyer(success.id, "PROCUREMENT_STAFF");
    await runWithOrganization(success.id, () => authService.updateBuyerTeamPermission(successAdminA.id, { buyerPermission: "PROCUREMENT_STAFF" }, {}, successAdminActor.id));
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: successAdminA.id } })).buyerPermission, "PROCUREMENT_STAFF");
    assert.equal(await prisma.user.count({ where: { organizationId: success.id, role: "BUYER", isActive: true, buyerPermission: { not: "PROCUREMENT_ADMIN" } } }), 2);

    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(exhausted.paidCode, `plan_test_${exhausted.paidCode.slice(5)}`));
    const exhaustedAdmin = await createBuyer(exhausted.id, "PROCUREMENT_ADMIN");
    const exhaustedActor = await createBuyer(exhausted.id, "PROCUREMENT_ADMIN");
    await createBuyer(exhausted.id, "PROCUREMENT_STAFF");
    await runWithOrganization(exhausted.id, () => assert.rejects(
      () => authService.updateBuyerTeamMember(exhaustedAdmin.id, { buyerPermission: "PROCUREMENT_STAFF" }, {}, exhaustedActor.id),
      (error: unknown) => error instanceof AppError && error.statusCode === 403,
    ));
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: exhaustedAdmin.id } })).buyerPermission, "PROCUREMENT_ADMIN");

    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(concurrent.paidCode, `plan_test_${concurrent.paidCode.slice(5)}`));
    const concurrentAdmins = await Promise.all([createBuyer(concurrent.id, "PROCUREMENT_ADMIN"), createBuyer(concurrent.id, "PROCUREMENT_ADMIN"), createBuyer(concurrent.id, "PROCUREMENT_ADMIN")]);
    const demotions = await runWithOrganization(concurrent.id, () => Promise.allSettled(concurrentAdmins.slice(0, 2).map((admin) =>
      authService.updateBuyerTeamPermission(admin.id, { buyerPermission: "PROCUREMENT_STAFF" }, {}, concurrentAdmins[2]!.id),
    )));
    assert.equal(demotions.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(demotions.filter((result) => result.status === "rejected").length, 1);
    assert.equal(await prisma.user.count({ where: { organizationId: concurrent.id, role: "BUYER", isActive: true, buyerPermission: { not: "PROCUREMENT_ADMIN" } } }), 1);

    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(lastAdmin.paidCode, `plan_test_${lastAdmin.paidCode.slice(5)}`));
    const twoAdmins = await Promise.all([createBuyer(lastAdmin.id, "PROCUREMENT_ADMIN"), createBuyer(lastAdmin.id, "PROCUREMENT_ADMIN")]);
    const lastAdminTransitions = await runWithOrganization(lastAdmin.id, () => Promise.allSettled([
      authService.updateBuyerTeamPermission(twoAdmins[0]!.id, { buyerPermission: "PROCUREMENT_STAFF" }, {}, twoAdmins[1]!.id),
      authService.updateBuyerTeamPermission(twoAdmins[1]!.id, { buyerPermission: "PROCUREMENT_STAFF" }, {}, twoAdmins[0]!.id),
    ]));
    assert.equal(lastAdminTransitions.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(lastAdminTransitions.filter((result) => result.status === "rejected").length, 1);
    assert.equal(await prisma.user.count({ where: { organizationId: lastAdmin.id, role: "BUYER", isActive: true, buyerPermission: "PROCUREMENT_ADMIN" } }), 1);

    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(promotion.paidCode, `plan_test_${promotion.paidCode.slice(5)}`));
    const employeeToPromote = await createBuyer(promotion.id, "PROCUREMENT_STAFF");
    const promotionActor = await createBuyer(promotion.id, "PROCUREMENT_ADMIN");
    await runWithOrganization(promotion.id, () => authService.updateBuyerTeamMember(employeeToPromote.id, { buyerPermission: "PROCUREMENT_ADMIN" }, {}, promotionActor.id));
    assert.equal(await prisma.user.count({ where: { organizationId: promotion.id, role: "BUYER", isActive: true, buyerPermission: { not: "PROCUREMENT_ADMIN" } } }), 0);
    assert.equal(await prisma.user.count({ where: { organizationId: promotion.id, role: "BUYER", isActive: true, buyerPermission: "PROCUREMENT_ADMIN" } }), 2);
    await assertCanAddEmployee(promotion.id);
    await assert.rejects(() => assertCanAddSuperAdmin(promotion.id), (error: unknown) => error instanceof AppError && error.statusCode === 403);

    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(adminCap.paidCode, `plan_test_${adminCap.paidCode.slice(5)}`));
    const adminCapEmployee = await createBuyer(adminCap.id, "PROCUREMENT_STAFF");
    const adminCapActor = await createBuyer(adminCap.id, "PROCUREMENT_ADMIN");
    await runWithOrganization(adminCap.id, () => assert.rejects(
      () => authService.updateBuyerTeamPermission(adminCapEmployee.id, { buyerPermission: "PROCUREMENT_ADMIN" }, {}, adminCapActor.id),
      (error: unknown) => error instanceof AppError && error.statusCode === 403,
    ));
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: adminCapEmployee.id } })).buyerPermission, "PROCUREMENT_STAFF");

    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(exhausted.paidCode, `plan_test_${exhausted.paidCode.slice(5)}`));
    const beforeInvite = await prisma.user.count({ where: { organizationId: exhausted.id } });
    await runWithOrganization(exhausted.id, () => assert.rejects(
      () => authService.createBuyerTeamMember({ name: "No seat", email: `no-seat-${randomUUID()}@example.invalid`, buyerPermission: "PROCUREMENT_STAFF" }, {}, exhaustedActor.id),
      (error: unknown) => error instanceof AppError && error.statusCode === 403,
    ));
    assert.equal(await prisma.user.count({ where: { organizationId: exhausted.id } }), beforeInvite);
  } finally {
    if (priorPolicy === undefined) delete process.env.BILLING_COMMERCIAL_POLICY_JSON;
    else process.env.BILLING_COMMERCIAL_POLICY_JSON = priorPolicy;
  }
});

test("Basic RFQ publication consumes one durable monthly quota event and rolls it back on publication failure", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
  assert.ok(pool);
  const basicPlan = await prisma.plan.findFirst({ where: { code: "BASIC", isActive: true } });
  assert.ok(basicPlan, "the migrated disposable catalog must contain the Basic plan");
  const organizationId = randomUUID();
  const buyerId = randomUUID();
  const rfqId = randomUUID();
  const suffix = randomUUID().replaceAll("-", "");
  const now = new Date();
  await prisma.organization.create({ data: {
    id: organizationId,
    name: "RFQ quota integration fixture",
    slug: `rfq-quota-${suffix}`,
    planId: basicPlan.id,
    billingEnforced: false,
  } });
  await prisma.user.create({ data: {
    id: buyerId,
    email: `rfq-quota-${suffix}@example.invalid`,
    name: "RFQ quota integration buyer",
    passwordHash: "not-a-login-secret",
    role: "BUYER",
    buyerPermission: "PROCUREMENT_ADMIN",
    organizationId,
  } });
  await prisma.rfq.create({ data: {
    id: rfqId,
    rfqCode: `RFQ-${suffix.slice(0, 12)}`,
    organizationId,
    title: "RFQ quota publication fixture",
    category: "General",
    requestingDept: "Procurement",
    createdById: buyerId,
    submissionDeadline: new Date(now.getTime() + 86_400_000),
  } });

  const publish = (targetRfqId: string) => prisma.$transaction(async (tx) => {
    await assertAndConsumeMonthlyBidQuota(tx, organizationId, targetRfqId);
    return tx.rfq.update({ where: { id: targetRfqId }, data: { status: "OPEN", publishedAt: new Date() } });
  });

  await assert.rejects(() => publish(randomUUID()));
  assert.equal(await prisma.organizationBidUsageEvent.count({ where: { organizationId } }), 0,
    "a failed publication must roll back the quota event");
  assert.equal((await prisma.rfq.findUniqueOrThrow({ where: { id: rfqId } })).status, "DRAFT");

  await Promise.all([publish(rfqId), publish(rfqId)]);
  assert.equal((await prisma.rfq.findUniqueOrThrow({ where: { id: rfqId } })).status, "OPEN");
  assert.equal(await prisma.rfq.count({ where: { organizationId } }), 1,
    "duplicate publication attempts must leave one persisted RFQ");
  assert.equal(await prisma.organizationBidUsageEvent.count({ where: { organizationId, rfqId } }), 1,
    "duplicate concurrent publication requests must create one quota event");
  await publish(rfqId);
  assert.equal(await prisma.organizationBidUsageEvent.count({ where: { organizationId, rfqId } }), 1,
    "a repeated publication retry must not consume quota again");

  const window = getKolkataMonthWindow();
  await pool.query(`INSERT INTO organization_bid_usage_events (id,"organizationId","rfqId","usageWindowKey")
    SELECT gen_random_uuid()::text,$1,'boundary-' || n,$2 FROM generate_series(1,248) AS n`, [organizationId, window.usageWindowKey]);
  await prisma.$transaction((tx) => assertAndConsumeMonthlyBidQuota(tx, organizationId, "boundary-250"));
  assert.equal(await prisma.organizationBidUsageEvent.count({ where: { organizationId, usageWindowKey: window.usageWindowKey } }), 250,
    "one real publication plus 248 boundary fixtures and the 250th allowance must be recorded");
  await assert.rejects(
    () => prisma.$transaction((tx) => assertAndConsumeMonthlyBidQuota(tx, organizationId, "boundary-251")),
    (error: unknown) => error instanceof AppError && error.statusCode === 403,
  );
  assert.equal(await prisma.organizationBidUsageEvent.count({ where: { organizationId, usageWindowKey: window.usageWindowKey } }), 250,
    "a rejected 251st monthly publication must not consume quota");
});

test("a verified new paid period starts a fresh RFQ allowance without deleting earlier bids", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
  assert.ok(pool);
  const priorPolicy = process.env.BILLING_COMMERCIAL_POLICY_JSON;
  const fixture = await createOrg({ enforced: true, basePurchaseOrders: true, maxEmployees: 2 });
  assert.ok(fixture.subscriptionId);
  const now = new Date();
  const calendar = getKolkataMonthWindow(now);
  const periodStart = new Date(Math.max(calendar.windowStart.getTime() + 1_000, now.getTime() - 10 * 60_000));
  await prisma.plan.update({ where: { id: fixture.paidPlanId }, data: { monthlyBidLimit: 2 } });
  await prisma.organizationSubscription.update({ where: { id: fixture.subscriptionId }, data: { currentPeriodStart: periodStart } });
  await prisma.organizationBidUsageEvent.createMany({ data: [
    { organizationId: fixture.id, rfqId: `old-${randomUUID()}`, usageWindowKey: calendar.usageWindowKey, consumedAt: calendar.windowStart },
    { organizationId: fixture.id, rfqId: `new-${randomUUID()}`, usageWindowKey: calendar.usageWindowKey, consumedAt: now },
  ] });
  try {
    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(fixture.paidCode, `plan_test_${fixture.paidCode.slice(5)}`));
    const usage = await getPlanUsage(fixture.id);
    assert.equal(usage.usage.monthlyBids, 1, "earlier same-month bids remain stored but do not use the new paid period's allowance");
    assert.equal(usage.remaining.monthlyBids, 1);
    await prisma.$transaction((tx) => assertAndConsumeMonthlyBidQuota(tx, fixture.id, `second-${randomUUID()}`));
    await assert.rejects(
      () => prisma.$transaction((tx) => assertAndConsumeMonthlyBidQuota(tx, fixture.id, `third-${randomUUID()}`)),
      (error: unknown) => error instanceof AppError && error.statusCode === 403,
    );
    assert.equal(await prisma.organizationBidUsageEvent.count({ where: { organizationId: fixture.id } }), 3,
      "the historical event and both newly counted events remain intact");
  } finally {
    if (priorPolicy === undefined) delete process.env.BILLING_COMMERCIAL_POLICY_JSON;
    else process.env.BILLING_COMMERCIAL_POLICY_JSON = priorPolicy;
  }
});

test("a verified lower plan preserves existing staff while blocking further seat growth", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
  assert.ok(pool);
  const priorPolicy = process.env.BILLING_COMMERCIAL_POLICY_JSON;
  const fixture = await createOrg({ enforced: true, basePurchaseOrders: true, baseMaxEmployees: 5, maxEmployees: 2 });
  const members = await Promise.all(Array.from({ length: 5 }, () => createBuyer(fixture.id, "PROCUREMENT_STAFF")));
  try {
    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(fixture.paidCode, `plan_test_${fixture.paidCode.slice(5)}`));
    const usage = await getPlanUsage(fixture.id);
    assert.equal(usage.plan.code, fixture.paidCode);
    assert.equal(usage.usage.employees, 5);
    assert.equal(usage.plan.limits.maxEmployees, 2);
    assert.equal(usage.remaining.employees, 0);
    await assert.rejects(() => assertCanAddEmployee(fixture.id),
      (error: unknown) => error instanceof AppError && error.statusCode === 403 && error.message.includes("currently 5"));
    assert.equal(await prisma.user.count({ where: { organizationId: fixture.id } }), 5,
      "activating a lower plan does not delete existing users");

    await prisma.user.updateMany({ where: { id: { in: members.slice(0, 4).map((member) => member.id) } }, data: { isActive: false } });
    assert.equal((await getPlanUsage(fixture.id)).usage.employees, 1);
    await assert.doesNotReject(() => assertCanAddEmployee(fixture.id));
    assert.equal(await prisma.user.count({ where: { organizationId: fixture.id } }), 5,
      "remediation deactivates seats while preserving their records");
  } finally {
    if (priorPolicy === undefined) delete process.env.BILLING_COMMERCIAL_POLICY_JSON;
    else process.env.BILLING_COMMERCIAL_POLICY_JSON = priorPolicy;
  }
});
