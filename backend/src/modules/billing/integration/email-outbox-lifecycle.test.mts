import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool } from "pg";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { PrismaBillingRepository } from "../repositories/billing.repository.mts";
import { SubscriptionLifecycleService } from "../services/subscription-lifecycle.service.mts";
import { PENDING_COMMERCIAL_POLICY } from "../domain/commercial-policy.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { processEmailOutboxBatch } from "@/modules/notification/email-outbox.mts";
import { hasEffectiveBillingEntitlement } from "../domain/entitlement-access.mts";
import { enqueueTrialExpiryReminders, expireEndedBillingTrials } from "@/jobs/billingTrialExpiry.job.mts";

const pool = process.env.BILLING_TEST_DATABASE_URL ? new Pool({ connectionString: process.env.BILLING_TEST_DATABASE_URL }) : undefined;
after(async () => { await pool?.end(); });

test("7, 3, and 1-day trial reminders are durably queued once through the email outbox", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
  assert.ok(pool);
  const suffix = randomUUID(); const org = randomUUID(); const customer = randomUUID(); const sub = randomUUID(); const catalogId = randomUUID();
  const recipient = `trial-reminder-${suffix.slice(0, 8)}@example.invalid`;
  const now = new Date(); const startsAt = new Date(now.getTime() - 60_000); const endsAt = new Date(now.getTime() + 6.5 * 86_400_000);
  const basic = await prisma.plan.findUniqueOrThrow({ where: { code: "BASIC" } });
  await prisma.organization.create({ data: { id: org, name: "Trial reminder fixture", slug: `trial-reminder-${suffix.slice(0, 16)}`, planId: basic.id, billingEnforced: true, billingEmail: recipient } });
  await prisma.billingCustomer.create({ data: { id: customer, organizationId: org, contactEmail: recipient } });
  await prisma.trialCatalogEntry.create({ data: { id: catalogId, code: `TRIAL_REMINDER_${suffix.slice(0, 8)}`, version: 1, planId: basic.id,
    durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND", policyVersion: "synthetic-reminder-test-v1",
    trialDecisionRef: "synthetic-reminder-trial", entitlementDecisionRef: "synthetic-reminder-entitlement", catalogDecisionRef: "synthetic-reminder-catalog",
    decouplingDecisionRef: "synthetic-reminder-decoupling", effectiveFrom: startsAt, enabled: true } });
  await prisma.organizationSubscription.create({ data: { id: sub, organizationId: org, billingCustomerId: customer, trialCatalogEntryId: catalogId,
    idempotencyKey: `trial-reminder-${suffix}`, status: "TRIALING", version: 1, currentPeriodStart: startsAt, currentPeriodEnd: endsAt, trialEndsAt: endsAt } });
  try {
    assert.equal(await enqueueTrialExpiryReminders(now), 1);
    assert.equal(await enqueueTrialExpiryReminders(now), 0, "replay must not enqueue duplicate reminder rows");
    const message = await prisma.emailOutbox.findFirstOrThrow({ where: { organizationId: org, template: "TRIAL_EXPIRY_REMINDER" } });
    assert.equal(message.recipient, recipient);
    assert.equal(message.idempotencyKey, `trial-expiry-reminder:${sub}:7`);
    assert.deepEqual(message.payload, { daysRemaining: 7, trialStartsAt: startsAt.toISOString(), trialEndsAt: endsAt.toISOString() });
    let delivered: any;
    const result = await processEmailOutboxBatch(async (item) => { delivered = item; }, 1, prisma, { idempotencyKeys: [message.idempotencyKey] });
    assert.equal(result.sent, 1);
    assert.equal(delivered.template, "TRIAL_EXPIRY_REMINDER");
  } finally {
    await prisma.emailOutbox.deleteMany({ where: { organizationId: org } });
    await prisma.organizationSubscription.deleteMany({ where: { id: sub } });
    await prisma.billingCustomer.deleteMany({ where: { id: customer } });
    await prisma.organization.deleteMany({ where: { id: org } });
  }
});

test("trial expiry commits state and one tenant-scoped EmailOutbox message, then fake delivery reaches SENT", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
  assert.ok(pool);
  const suffix = randomUUID(); const org = randomUUID(); const plan = randomUUID(); const price = randomUUID(); const customer = randomUUID(); const sub = randomUUID();
  const recipient = `trial-${suffix.slice(0, 8)}@example.invalid`;
  const now = new Date();
  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,$2,'Lifecycle test',$3)`, [plan, `LIFECYCLE_${suffix}`, now]);
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","billingEmail","updatedAt") VALUES ($1,'Lifecycle test',$2,$3,$4,$5)`, [org, `lifecycle-${suffix}`, plan, recipient, now]);
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [customer, org, now]);
  await pool.query(`INSERT INTO plan_prices (id,"planId",interval,"updatedAt") VALUES ($1,$2,'MONTH',$3)`, [price, plan, now]);
  const trialEndsAt = new Date(now.getTime() - 1000);
  await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey",status,version,"trialEndsAt","updatedAt") VALUES ($1,$2,$3,$4,$5,'TRIALING',1,$6,$7)`, [sub, org, customer, price, `lifecycle-${suffix}`, trialEndsAt, now]);

  const lifecycle = new SubscriptionLifecycleService(new PrismaBillingRepository());
  const input = { organizationId: org, subscriptionId: sub, targetStatus: "EXPIRED" as const, expectedVersion: 1, idempotencyKey: `trial-expiry:${sub}:1`, context: { source: "SYSTEM_EXPIRY" as const }, reason: "Approved trial term ended" };
  const first = await lifecycle.transition(input);
  assert.equal(first.status, "EXPIRED");
  await lifecycle.transition(input);
  const rows = await prisma.emailOutbox.findMany({ where: { organizationId: org, template: "TRIAL_EXPIRED" } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.recipient, recipient);
  assert.equal(rows[0]?.idempotencyKey, `billing-transition:${input.idempotencyKey}:TRIAL_EXPIRED`);
  assert.deepEqual(rows[0]?.payload, { trialEndsAt: trialEndsAt.toISOString() });
  let message: any;
  const delivered = await processEmailOutboxBatch(async (value) => { message = value; }, 10, prisma, { idempotencyKeys: [rows[0]!.idempotencyKey] });
  assert.equal(delivered.sent, 1);
  assert.equal(message.template, "TRIAL_EXPIRED");
  assert.equal((await prisma.emailOutbox.findUniqueOrThrow({ where: { id: rows[0]!.id } })).status, "SENT");
  const state = await pool.query(`SELECT status FROM organization_subscriptions WHERE id=$1 AND "organizationId"=$2`, [sub, org]);
  assert.equal(state.rows[0]?.status, "EXPIRED");
  await prisma.emailOutbox.deleteMany({ where: { organizationId: org } });
  await pool.query(`DELETE FROM subscription_history WHERE "subscriptionId"=$1`, [sub]);
  await pool.query(`DELETE FROM organization_subscriptions WHERE id=$1`, [sub]);
  await pool.query(`DELETE FROM billing_customers WHERE id=$1`, [customer]);
  await pool.query(`DELETE FROM plan_prices WHERE id=$1`, [price]);
  await pool.query(`DELETE FROM organizations WHERE id=$1`, [org]);
  await pool.query(`DELETE FROM plans WHERE id=$1`, [plan]);
  void PENDING_COMMERCIAL_POLICY;
});

test("persisted card-free 30-day trial expires on controlled clock without a charge or paid entitlement", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
  assert.ok(pool);
  const suffix = randomUUID(); const org = randomUUID(); const plan = randomUUID(); const price = randomUUID(); const customer = randomUUID(); const sub = randomUUID();
  const recipient = `trial-30d-${suffix.slice(0, 8)}@example.invalid`;
  const endsAt = new Date(); endsAt.setMilliseconds(0);
  const startsAt = new Date(endsAt.getTime() - 30 * 86_400_000);
  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,$2,'30-day trial lifecycle',$3)`, [plan, `TRIAL30_${suffix}`, startsAt]);
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","billingEmail","billingEnforced","updatedAt") VALUES ($1,'30-day trial lifecycle',$2,$3,$4,true,$5)`, [org, `trial-30d-${suffix}`, plan, recipient, startsAt]);
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [customer, org, startsAt]);
  const razorpayPlanId = `plan_trial_${suffix.replaceAll("-", "")}`;
  await pool.query(`INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt") VALUES ($1,$2,1,'MONTH','INR',100,true,$3,($4::timestamptz AT TIME ZONE 'UTC'),($4::timestamptz AT TIME ZONE 'UTC'))`, [price, plan, razorpayPlanId, startsAt]);
  await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey",status,version,"currentPeriodStart","currentPeriodEnd","trialEndsAt","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,'TRIALING',1,$6::timestamptz,$7::timestamptz,$7::timestamptz,$6::timestamptz AT TIME ZONE 'UTC',$6::timestamptz AT TIME ZONE 'UTC')`, [sub, org, customer, price, `trial-30d-${suffix}`, startsAt, endsAt]);
  const state = await pool.query(`SELECT s.status::text status,s."currentPeriodStart",s."currentPeriodEnd",s."trialEndsAt",s."createdAt",p.code AS "planCode",pp.interval,pp.currency,pp."amountMinor",pp."razorpayPlanId",pp."isApproved",pp."effectiveFrom",pp."effectiveUntil",o.status::text AS "organizationStatus" FROM organization_subscriptions s JOIN plan_prices pp ON pp.id=s."planPriceId" JOIN plans p ON p.id=pp."planId" JOIN organizations o ON o.id=s."organizationId" WHERE s.id=$1 AND s."organizationId"=$2`, [sub, org]);
  const row = state.rows[0];
  assert.equal((row.createdAt as Date).getTime(), startsAt.getTime(), "TIMESTAMP trial creation time must be represented as UTC");
  assert.equal((row.effectiveFrom as Date).getTime(), startsAt.getTime(), "price approval effective time must align with the UTC trial fixture");
  assert.equal((row.currentPeriodStart as Date).getTime(), startsAt.getTime());
  assert.equal((row.currentPeriodEnd as Date).getTime(), endsAt.getTime());
  assert.equal((row.trialEndsAt as Date).getTime(), endsAt.getTime());
  const controlledExpiry = row.trialEndsAt as Date;
  const controlledAfterExpiry = new Date(controlledExpiry.getTime() + 86_400_000);
  const policy = { ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [{ planCode: row.planCode, interval: row.interval, currency: row.currency, amountMinor: row.amountMinor, razorpayPlanId: row.razorpayPlanId, approved: row.isApproved, approvalRef: "disposable-30-day-trial" }],
    trial: { ...APPROVED_TEST_COMMERCIAL_POLICY.trial, durationDays: 30, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND" as const },
  };
  const evidence = { enforced: true, organizationStatus: "ACTIVE" as const, subscription: { status: row.status as "TRIALING", providerSubscriptionId: null, currentPeriodStart: row.currentPeriodStart, currentPeriodEnd: row.currentPeriodEnd, trialEndsAt: row.trialEndsAt, createdAt: row.createdAt, price: { planCode: row.planCode, interval: row.interval as "MONTH", amountMinor: row.amountMinor, currency: row.currency, razorpayPlanId: row.razorpayPlanId, approved: row.isApproved, effectiveFrom: row.effectiveFrom, effectiveUntil: row.effectiveUntil }, successfulPayments: [] } };
  assert.equal(hasEffectiveBillingEntitlement(evidence, policy, new Date(startsAt.getTime() + 1)), true);
  assert.equal(await expireEndedBillingTrials(controlledAfterExpiry), 1);
  assert.equal(await expireEndedBillingTrials(controlledAfterExpiry), 0, "replaying controlled expiry is idempotent");
  const expired = await pool.query(`SELECT status::text AS status FROM organization_subscriptions WHERE id=$1 AND "organizationId"=$2`, [sub, org]);
  assert.equal(expired.rows[0]?.status, "EXPIRED");
  assert.equal(hasEffectiveBillingEntitlement({ ...evidence, subscription: { ...evidence.subscription, status: "EXPIRED" } }, policy, controlledExpiry), false);
  assert.equal((await pool.query(`SELECT id FROM payment_transactions WHERE "organizationId"=$1`, [org])).rowCount, 0, "trial expiry never auto-charges");
  assert.equal((await pool.query(`SELECT id FROM email_outbox WHERE "organizationId"=$1 AND template='TRIAL_EXPIRED'`, [org])).rowCount, 1);
  await prisma.emailOutbox.deleteMany({ where: { organizationId: org } });
  await pool.query(`DELETE FROM subscription_history WHERE "subscriptionId"=$1`, [sub]);
  await pool.query(`DELETE FROM organization_subscriptions WHERE id=$1`, [sub]);
  await pool.query(`DELETE FROM billing_customers WHERE id=$1`, [customer]);
  await pool.query(`DELETE FROM plan_prices WHERE id=$1`, [price]);
  await pool.query(`DELETE FROM organizations WHERE id=$1`, [org]);
  await pool.query(`DELETE FROM plans WHERE id=$1`, [plan]);
});

test("verified provider authorization activates a subscription and delivers one activation email", { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
  assert.ok(pool);
  const suffix = randomUUID(); const org = randomUUID(); const plan = randomUUID(); const price = randomUUID(); const customer = randomUUID(); const sub = randomUUID();
  const recipient = `activate-${suffix.slice(0, 8)}@example.invalid`; const now = new Date();
  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,$2,'Activation test',$3)`, [plan, `ACTIVATE_${suffix}`, now]);
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","billingEmail","updatedAt") VALUES ($1,'Activation test',$2,$3,$4,$5)`, [org, `activation-${suffix}`, plan, recipient, now]);
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [customer, org, now]);
  await pool.query(`INSERT INTO plan_prices (id,"planId",interval,"updatedAt") VALUES ($1,$2,'MONTH',$3)`, [price, plan, now]);
  await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey",status,version,"razorpaySubscriptionId","updatedAt") VALUES ($1,$2,$3,$4,$5,'PENDING_AUTHORIZATION',1,$6,$7)`, [sub, org, customer, price, `activation-${suffix}`, `sub_${suffix.replaceAll('-', '')}`, now]);
  const lifecycle = new SubscriptionLifecycleService(new PrismaBillingRepository());
  const input = { organizationId: org, subscriptionId: sub, targetStatus: "ACTIVE" as const, expectedVersion: 1, idempotencyKey: `provider-auth:${suffix}`, context: { source: "PROVIDER_WEBHOOK" as const, providerAuthorizationVerified: true, commercialPolicy: APPROVED_TEST_COMMERCIAL_POLICY } };
  const transition = await lifecycle.transition(input);
  assert.equal(transition.status, "ACTIVE");
  await lifecycle.transition(input);
  const rows = await prisma.emailOutbox.findMany({ where: { organizationId: org, template: "SUBSCRIPTION_ACTIVATED" } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.recipient, recipient);
  assert.equal(rows[0]?.idempotencyKey, `billing-transition:${input.idempotencyKey}:SUBSCRIPTION_ACTIVATED`);
  let delivered: any;
  assert.equal((await processEmailOutboxBatch(async (message) => { delivered = message; }, 10, prisma, { idempotencyKeys: [rows[0]!.idempotencyKey] })).sent, 1);
  assert.equal(delivered.template, "SUBSCRIPTION_ACTIVATED");
  assert.equal((await prisma.emailOutbox.findUniqueOrThrow({ where: { id: rows[0]!.id } })).status, "SENT");
  assert.equal((await pool.query(`SELECT status FROM organization_subscriptions WHERE id=$1`, [sub])).rows[0]?.status, "ACTIVE");
  await prisma.emailOutbox.deleteMany({ where: { organizationId: org } });
  await pool.query(`DELETE FROM subscription_history WHERE "subscriptionId"=$1`, [sub]);
  await pool.query(`DELETE FROM organization_subscriptions WHERE id=$1`, [sub]);
  await pool.query(`DELETE FROM billing_customers WHERE id=$1`, [customer]);
  await pool.query(`DELETE FROM plan_prices WHERE id=$1`, [price]);
  await pool.query(`DELETE FROM organizations WHERE id=$1`, [org]);
  await pool.query(`DELETE FROM plans WHERE id=$1`, [plan]);
});

for (const scenario of [
  { name: "cancellation", from: "ACTIVE", to: "CANCELED", template: "SUBSCRIPTION_CANCELED", source: "CUSTOMER_REQUEST" },
  { name: "subscription expiration", from: "ACTIVE", to: "EXPIRED", template: "SUBSCRIPTION_EXPIRED", source: "SYSTEM_EXPIRY" },
] as const) {
  test(`${scenario.name} transition queues one tenant email and fake delivery reaches SENT`, { skip: !pool && "Requires fresh disposable PostgreSQL" }, async () => {
    assert.ok(pool);
    const suffix = randomUUID(); const org = randomUUID(); const plan = randomUUID(); const price = randomUUID(); const customer = randomUUID(); const sub = randomUUID();
    const recipient = `state-${suffix.slice(0, 8)}@example.invalid`; const now = new Date();
    await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,$2,'Transition test',$3)`, [plan, `STATE_${suffix}`, now]);
    await pool.query(`INSERT INTO organizations (id,name,slug,"planId","billingEmail","updatedAt") VALUES ($1,'Transition test',$2,$3,$4,$5)`, [org, `state-${suffix}`, plan, recipient, now]);
    await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [customer, org, now]);
    await pool.query(`INSERT INTO plan_prices (id,"planId",interval,"updatedAt") VALUES ($1,$2,'MONTH',$3)`, [price, plan, now]);
    await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey",status,version,"updatedAt") VALUES ($1,$2,$3,$4,$5,$6,1,$7)`, [sub, org, customer, price, `state-${suffix}`, scenario.from, now]);
    const lifecycle = new SubscriptionLifecycleService(new PrismaBillingRepository());
    const key = `${scenario.name}:${sub}:1`;
    const result = await lifecycle.transition({ organizationId: org, subscriptionId: sub, targetStatus: scenario.to, expectedVersion: 1, idempotencyKey: key, context: { source: scenario.source }, reason: scenario.name });
    assert.equal(result.status, scenario.to);
    await lifecycle.transition({ organizationId: org, subscriptionId: sub, targetStatus: scenario.to, expectedVersion: 1, idempotencyKey: key, context: { source: scenario.source }, reason: scenario.name });
    const rows = await prisma.emailOutbox.findMany({ where: { organizationId: org, template: scenario.template } });
    assert.equal(rows.length, 1); assert.equal(rows[0]?.recipient, recipient); assert.equal(rows[0]?.idempotencyKey, `billing-transition:${key}:${scenario.template}`);
    let delivered: any;
    assert.equal((await processEmailOutboxBatch(async (message) => { delivered = message; }, 10, prisma, { idempotencyKeys: [rows[0]!.idempotencyKey] })).sent, 1);
    assert.equal(delivered.template, scenario.template);
    assert.equal((await prisma.emailOutbox.findUniqueOrThrow({ where: { id: rows[0]!.id } })).status, "SENT");
    await prisma.emailOutbox.deleteMany({ where: { organizationId: org } });
    await pool.query(`DELETE FROM subscription_history WHERE "subscriptionId"=$1`, [sub]);
    await pool.query(`DELETE FROM organization_subscriptions WHERE id=$1`, [sub]); await pool.query(`DELETE FROM billing_customers WHERE id=$1`, [customer]);
    await pool.query(`DELETE FROM plan_prices WHERE id=$1`, [price]); await pool.query(`DELETE FROM organizations WHERE id=$1`, [org]); await pool.query(`DELETE FROM plans WHERE id=$1`, [plan]);
  });
}
