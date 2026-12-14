import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool } from "pg";
import { PrismaBillingRepository } from "../repositories/billing.repository.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { shutdownDb } from "@/lib/prisma.mts";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 3 }) : undefined;
after(async () => {
  await pool?.end();
  if (databaseUrl) await shutdownDb();
});

test("Core checkout persistence resolves only approved server pricing and stays pending after provider reference attach", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const now = new Date();
  const orgId = randomUUID();
  const planCode = `TEST_ONLY_${orgId.replaceAll("-", "").slice(0, 12)}`;
  const planId = randomUUID();
  const customerId = randomUUID();
  let planPriceId: string;
  const slug = `p3a-checkout-${orgId}`;
  const sourcePrice = APPROVED_TEST_COMMERCIAL_POLICY.prices.find((price) => price.planCode === "TEST_ONLY" && price.interval === "MONTH");
  assert.ok(sourcePrice, "approved TEST_ONLY monthly price fixture must exist");
  const policyPrice = { ...sourcePrice, planCode, razorpayPlanId: `plan_phase3a_${orgId.replaceAll("-", "")}` };
  const razorpayPlanId = policyPrice.razorpayPlanId;
  const testPolicy = { ...APPROVED_TEST_COMMERCIAL_POLICY, prices: [policyPrice] };
  await pool.query(`INSERT INTO plans (id,code,name,"publicationStatus","updatedAt") VALUES ($1,$2,'Approved test plan','PUBLIC',$3)`, [planId, planCode, now]);
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","updatedAt") VALUES ($1,'Checkout test org',$2,$3,$4)`, [orgId, slug, planId, now]);
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [customerId, orgId, now]);
  const findPolicyPrice = () => pool.query<{ id: string; version: number; interval: string; currency: string; amountMinor: number; isApproved: boolean; razorpayPlanId: string }>(
    `SELECT id,version,interval,currency,"amountMinor","isApproved","razorpayPlanId" FROM plan_prices WHERE "planId"=$1 AND interval=$2 AND version=1`,
    [planId, policyPrice.interval],
  );
  let price = await findPolicyPrice();
  if (!price.rows[0]) {
    await pool.query(
      `INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt") VALUES ($1,$2,1,$3,$4,$5,true,$6,($7::timestamptz AT TIME ZONE 'UTC'),($7::timestamptz AT TIME ZONE 'UTC')) ON CONFLICT ("planId",interval,version) DO NOTHING`,
      [randomUUID(), planId, policyPrice.interval, policyPrice.currency, policyPrice.amountMinor, razorpayPlanId, now],
    );
    price = await findPolicyPrice();
  }
  assert.equal(price.rowCount, 1, "approved shared TEST_ONLY price must exist or be created");
  const approvedPrice = price.rows[0]!;
  assert.deepEqual({
    version: approvedPrice.version,
    interval: approvedPrice.interval,
    currency: approvedPrice.currency,
    amountMinor: Number(approvedPrice.amountMinor),
    isApproved: approvedPrice.isApproved,
    razorpayPlanId: approvedPrice.razorpayPlanId,
  }, {
    version: 1,
    interval: policyPrice.interval,
    currency: policyPrice.currency,
    amountMinor: policyPrice.amountMinor,
    isApproved: policyPrice.approved,
    razorpayPlanId: policyPrice.razorpayPlanId,
  }, "shared TEST_ONLY price must match the approved commercial fixture exactly");
  planPriceId = approvedPrice.id;
  const newerPriceId = randomUUID();
  await pool.query(
    `INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt")
     VALUES ($1,$2,2,'MONTH','INR',$3,true,$4,now() - interval '1 second',now())`,
    [newerPriceId, planId, policyPrice.amountMinor + 100, `plan_phase3a_newer_${orgId.replaceAll("-", "")}`],
  );
  await pool.query(`UPDATE organizations SET "assignedPlanPriceId"=$2 WHERE id=$1`, [orgId, planPriceId]);

  const repository = new PrismaBillingRepository();
  const target = await repository.resolveCheckoutTarget({ organizationId: orgId, planCode, interval: "MONTH", policy: testPolicy });
  assert.equal(target?.planPriceId, planPriceId, "the assigned price wins over a newer price version");
  assert.equal(target?.razorpayPlanId, razorpayPlanId);
  assert.equal(target?.billingCustomerId, customerId);
  await assert.rejects(
    repository.resolveCheckoutTarget({ organizationId: orgId, planCode, interval: "YEAR", policy: testPolicy }),
    /assigned .* MONTH/,
  );
  await assert.rejects(repository.createPendingSubscription({
    organizationId: orgId, actorUserId: "synthetic-billing-admin", billingCustomerId: customerId,
    planPriceId: newerPriceId, idempotencyKey: `wrong-assigned-price-${orgId}`, commercialPolicy: testPolicy,
  }), /exact platform-assigned plan/);
  await pool.query(`UPDATE plan_prices SET "isApproved"=false WHERE id=$1`, [planPriceId]);
  await assert.rejects(
    repository.resolveCheckoutTarget({ organizationId: orgId, planCode, interval: "MONTH", policy: testPolicy }),
    /assigned .* price is no longer approved, effective, or linked to Razorpay/,
  );
  await pool.query(`UPDATE plan_prices SET "isApproved"=true WHERE id=$1`, [planPriceId]);

  const trialId = randomUUID();
  const trialEnd = new Date(now.getTime() + 30 * 86_400_000);
  await pool.query(`INSERT INTO organization_subscriptions
    (id,"organizationId","billingCustomerId","planPriceId",status,"idempotencyKey","currentPeriodStart","currentPeriodEnd","trialEndsAt","updatedAt")
    VALUES ($1,$2,$3,$4,'TRIALING',$5,$6::timestamptz,$7::timestamptz,$7::timestamptz,($6::timestamptz AT TIME ZONE 'UTC'))`,
    [trialId, orgId, customerId, planPriceId, `trial-${orgId}`, now, trialEnd]);
  const trialSelection = await repository.resolveCheckoutTarget({ organizationId: orgId, planCode, interval: "MONTH", policy: testPolicy });
  assert.equal(trialSelection?.planPriceId, newerPriceId, "a trialing organization may select a current public price");

  const idempotencyKey = `phase3a-checkout-${orgId}`;
  const first = await repository.createPendingSubscription({ organizationId: orgId, actorUserId: "synthetic-billing-admin", billingCustomerId: customerId, planPriceId, idempotencyKey, commercialPolicy: testPolicy });
  assert.equal(first.status, "PENDING_AUTHORIZATION");
  assert.equal(first.replayed, false);
  const replay = await repository.createPendingSubscription({ organizationId: orgId, actorUserId: "synthetic-billing-admin", billingCustomerId: customerId, planPriceId, idempotencyKey, commercialPolicy: testPolicy });
  assert.equal(replay.id, first.id);
  assert.equal(replay.replayed, true);

  const providerSubId = `sub_${randomUUID().replaceAll("-", "")}`;
  await repository.attachProviderSubscription({ organizationId: orgId, subscriptionId: first.id, providerSubscriptionId: providerSubId });
  const stored = await pool.query<{ status: string; razorpaySubscriptionId: string; planId: string }>(`
    SELECT s.status,s."razorpaySubscriptionId",o."planId"
    FROM organization_subscriptions s JOIN organizations o ON o.id=s."organizationId"
    WHERE s.id=$1 AND s."organizationId"=$2
  `, [first.id, orgId]);
  assert.deepEqual(stored.rows[0], { status: "PENDING_AUTHORIZATION", razorpaySubscriptionId: providerSubId, planId });
  const trial = await pool.query(`SELECT status,"trialEndsAt" FROM organization_subscriptions WHERE id=$1`, [trialId]);
  assert.equal(trial.rows[0].status, "TRIALING", "opening and attaching checkout must preserve trial access");
  assert.equal(trial.rows[0].trialEndsAt.getTime(), trialEnd.getTime());
  await assert.rejects(repository.createPendingSubscription({
    organizationId: orgId, actorUserId: "synthetic-billing-admin", billingCustomerId: customerId,
    planPriceId, idempotencyKey: `duplicate-${orgId}`, commercialPolicy: testPolicy,
  }), /already has a current/);
  const audit = await pool.query<{ count: string }>(`SELECT count(*)::text AS count FROM billing_audit_logs WHERE "organizationId"=$1 AND "entityId"=$2 AND action='CORE_CHECKOUT_PENDING'`, [orgId, first.id]);
  assert.equal(Number(audit.rows[0]?.count), 1);

  await pool.query(`DELETE FROM subscription_history WHERE "subscriptionId"=$1`, [first.id]);
  await pool.query(`DELETE FROM billing_audit_logs WHERE "organizationId"=$1 AND "entityId"=$2`, [orgId, first.id]);
  await pool.query(`DELETE FROM organization_subscriptions WHERE id=$1 AND "organizationId"=$2`, [first.id, orgId]);
  await pool.query(`DELETE FROM organization_subscriptions WHERE id=$1`, [trialId]);
  await pool.query(`DELETE FROM billing_customers WHERE id=$1 AND "organizationId"=$2`, [customerId, orgId]);
  await pool.query(`DELETE FROM organizations WHERE id=$1`, [orgId]);
  await pool.query(`DELETE FROM plan_prices WHERE id=$1 AND "planId"=$2`, [newerPriceId, planId]);
  await pool.query(`DELETE FROM plan_prices WHERE id=$1 AND "planId"=$2`, [planPriceId, planId]);
  await pool.query(`DELETE FROM plans WHERE id=$1`, [planId]);
});
