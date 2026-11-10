import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool } from "pg";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { resolveOrgPlanContext } from "@/lib/orgContext.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { assertCanAddEmployee, assertCanAddVendor, assertFeature, loadOrgWithPlan, withOrgQuotaLock } from "@/lib/planLimits.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "@/modules/billing/domain/commercial-policy.fixture.mts";

const pool = process.env.BILLING_TEST_DATABASE_URL ? new Pool({ connectionString: process.env.BILLING_TEST_DATABASE_URL }) : undefined;
after(async () => { await pool?.end(); });

async function createOrg(input: { enforced: boolean; basePurchaseOrders: boolean; effectivePurchaseOrders?: boolean; maxEmployees: number; baseMaxEmployees?: number; maxVendors?: number; baseMaxVendors?: number }) {
  assert.ok(pool);
  const id = randomUUID(); const basePlanId = randomUUID(); const paidPlanId = randomUUID();
  const customerId = randomUUID(); const priceId = randomUUID(); const subscriptionId = randomUUID();
  const suffix = randomUUID().replaceAll("-", ""); const now = new Date();
  const baseCode = `BASE_${suffix}`; const paidCode = `PAID_${suffix}`;
  await pool.query(`INSERT INTO plans (id,code,name,"maxEmployees","maxVendors","featurePurchaseOrders","updatedAt") VALUES ($1,$2,'Base test',$3,$4,$5,$9),($6,$7,'Paid test',$8,$10,$11,$9)`, [basePlanId, baseCode, input.baseMaxEmployees ?? 0, input.baseMaxVendors ?? null, input.basePurchaseOrders, paidPlanId, paidCode, input.maxEmployees, now, input.maxVendors ?? null, input.effectivePurchaseOrders ?? true]);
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
    }
  } finally {
    if (priorPolicy === undefined) delete process.env.BILLING_COMMERCIAL_POLICY_JSON;
    else process.env.BILLING_COMMERCIAL_POLICY_JSON = priorPolicy;
  }
});

test("paid BASIC plan overrides legacy BUSINESS features and quotas without rewriting the organization plan", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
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
  try {
    process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policyFor(fixture.paidCode, `plan_test_${fixture.paidCode.slice(5)}`));
    const resolved = await resolveOrgPlanContext(fixture.id);
    assert.equal(resolved.planCode, fixture.paidCode);
    assert.equal(resolved.features?.purchaseOrders, false);
    await assert.rejects(() => assertFeature(fixture.id, "purchaseOrders"), (error: unknown) => error instanceof AppError && error.statusCode === 403);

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
    await assert.rejects(() => assertCanAddEmployee(fixture.id), (error: unknown) => error instanceof AppError && error.statusCode === 403 && error.message.includes("3 users"));

    for (let index = 0; index < 25; index += 1) {
      const vendorSuffix = randomUUID().slice(0, 8);
      await prisma.vendor.create({ data: {
        vendorCode: `BASIC-${vendorSuffix}`,
        organizationId: fixture.id,
        tradingName: `Basic quota vendor ${index}`,
        primaryEmail: `basic-vendor-${vendorSuffix}@example.invalid`,
      } });
    }
    await assert.rejects(() => assertCanAddVendor(fixture.id), (error: unknown) => error instanceof AppError && error.statusCode === 403 && error.message.includes("25 vendors"));

    const stored = await prisma.organization.findUniqueOrThrow({ where: { id: fixture.id }, select: { plan: { select: { code: true } } } });
    assert.equal(stored.plan.code, fixture.baseCode);
  } finally {
    if (priorPolicy === undefined) delete process.env.BILLING_COMMERCIAL_POLICY_JSON;
    else process.env.BILLING_COMMERCIAL_POLICY_JSON = priorPolicy;
  }
});
