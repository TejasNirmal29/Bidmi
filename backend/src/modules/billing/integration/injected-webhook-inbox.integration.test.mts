import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { after, test } from "node:test";
import express from "express";
import { Pool } from "pg";
import type { RazorpaySubscriptionProvider } from "../ports/billing-ports.mts";
import type { RazorpayHttpProvider } from "../providers/razorpay/razorpay-provider.mts";
import { PostgresBillingWebhookProcessor } from "../services/durable-webhook-processor.mts";
import { mountRazorpayWebhookRoute, readRazorpayWebhookRuntime } from "../providers/razorpay/webhook-runtime.mts";
import { RazorpayBillingWebhookSynchronizer } from "../services/razorpay-webhook-synchronizer.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { hasEffectiveBillingEntitlement } from "../domain/entitlement-access.mts";

const url = process.env.BILLING_TEST_DATABASE_URL;
const pool = url ? new Pool({ connectionString: url, max: 2 }) : undefined;
after(async () => { await pool?.end(); });

test("signed injected-provider webhook persists in the disposable PostgreSQL inbox", { skip: !pool && "requires disposable BILLING_TEST_DATABASE_URL" }, async () => {
  assert.ok(pool);
  const secret = `phase32c-${randomUUID()}`;
  const suffix = randomUUID();
  const now = new Date();
  const orgId = randomUUID(); const customerId = randomUUID();
  const subscriptionId = randomUUID();
  const providerSubscriptionId = `sub_${randomUUID().replaceAll("-", "")}`;
  const providerCustomerId = `cust_${randomUUID().replaceAll("-", "")}`;
  const paymentId = `pay_${randomUUID().replaceAll("-", "")}`;
  const periodStart = new Date(Date.now() - 60_000);
  const periodEnd = new Date(Date.now() + 30 * 86_400_000);
  const planCode = `WEBHOOK_${suffix.replaceAll("-", "").slice(0, 12)}`;
  const planId = randomUUID();
  const sourcePrice = APPROVED_TEST_COMMERCIAL_POLICY.prices.find((price) => price.planCode === "TEST_ONLY" && price.interval === "MONTH");
  assert.ok(sourcePrice);
  const policyPrice = { ...sourcePrice, planCode, razorpayPlanId: `plan_webhook_${suffix.replaceAll("-", "")}` };
  const testPolicy = { ...APPROVED_TEST_COMMERCIAL_POLICY, prices: [policyPrice] };
  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,$2,'Approved webhook test plan',$3)`, [planId, planCode, now]);
  const existingPrice = await pool.query<{ id: string; version: number; interval: string; amountMinor: number; currency: string; razorpayPlanId: string; isApproved: boolean }>(`SELECT id,version,interval,"amountMinor",currency,"razorpayPlanId","isApproved" FROM plan_prices WHERE "planId"=$1 AND interval=$2 AND version=1`, [planId, policyPrice.interval]);
  let priceId = existingPrice.rows[0]?.id;
  if (existingPrice.rows[0]) {
    const row = existingPrice.rows[0];
    assert.deepEqual({ version: row.version, interval: row.interval, amountMinor: row.amountMinor, currency: row.currency, razorpayPlanId: row.razorpayPlanId, approved: row.isApproved }, { version: 1, interval: policyPrice.interval, amountMinor: policyPrice.amountMinor, currency: policyPrice.currency, razorpayPlanId: policyPrice.razorpayPlanId, approved: true });
  } else {
    const candidatePriceId = randomUUID();
    await pool.query(`INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt") VALUES ($1,$2,1,$3,$4,$5,true,$6,now(),now()) ON CONFLICT ("planId",interval,version) DO NOTHING`, [candidatePriceId, planId, policyPrice.interval, policyPrice.currency, policyPrice.amountMinor, policyPrice.razorpayPlanId]);
    const selected = await pool.query<{ id: string; version: number; interval: string; amountMinor: number; currency: string; razorpayPlanId: string; isApproved: boolean }>(`SELECT id,version,interval,"amountMinor",currency,"razorpayPlanId","isApproved" FROM plan_prices WHERE "planId"=$1 AND interval=$2 AND version=1`, [planId, policyPrice.interval]);
    assert.equal(selected.rowCount, 1);
    const row = selected.rows[0]!;
    assert.deepEqual({ version: row.version, interval: row.interval, amountMinor: row.amountMinor, currency: row.currency, razorpayPlanId: row.razorpayPlanId, approved: row.isApproved }, { version: 1, interval: policyPrice.interval, amountMinor: policyPrice.amountMinor, currency: policyPrice.currency, razorpayPlanId: policyPrice.razorpayPlanId, approved: true });
    priceId = row.id;
  }
  assert.ok(priceId);
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","billingEnforced","updatedAt") VALUES ($1,'Synthetic activation',$2,$3,true,$4)`, [orgId, `activation-${suffix}`, planId, now]);
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [customerId, orgId, now]);
  await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","razorpaySubscriptionId",status,version,"updatedAt") VALUES ($1,$2,$3,$4,$5,$6,'PENDING_AUTHORIZATION',1,$7)`, [subscriptionId, orgId, customerId, priceId, `phase32c-${suffix}`, providerSubscriptionId, now]);
  const before = await pool.query(`SELECT status,version FROM organization_subscriptions WHERE id=$1`, [subscriptionId]);
  assert.deepEqual(before.rows[0], { status: "PENDING_AUTHORIZATION", version: 1 });
  const provider: RazorpaySubscriptionProvider & Pick<RazorpayHttpProvider, "fetchPayment"> = {
    createSubscription: async () => ({ subscriptionId: "sub_synthetic", status: "created" }),
    fetchSubscription: async (id) => ({ subscriptionId: id, status: "active", planId: policyPrice.razorpayPlanId, providerCustomerId, currentPeriodStart: periodStart, currentPeriodEnd: periodEnd }),
    fetchPayment: async (id) => ({ id, status: "captured", amount: 100, currency: "INR", subscription_id: providerSubscriptionId, createdAt: new Date() }),
    cancelSubscription: async (subscriptionId) => ({ subscriptionId, status: "cancelled" }),
  };
  const env = {
    BILLING_RAZORPAY_WEBHOOK_ENABLED: "true", BILLING_PROVIDER_MODE: "razorpay_test",
    BILLING_RAZORPAY_TEST_APPROVED: "true", BILLING_RAZORPAY_TEST_APPROVAL_REF: "PHASE32C-INBOX-TEST",
    RAZORPAY_WEBHOOK_SECRET: secret,
    RAZORPAY_ACCOUNT_ID: "acc_synthetictest",
  } as NodeJS.ProcessEnv;
  const runtime = readRazorpayWebhookRuntime(env, { provider });
  const inbox = new PostgresBillingWebhookProcessor(pool);
  const app = express();
  mountRazorpayWebhookRoute(app, runtime, inbox);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const eventId = `evt_${randomUUID().replaceAll("-", "")}`;
  const body = Buffer.from(JSON.stringify({ event: "subscription.charged", account_id: "acc_synthetictest", created_at: Math.floor(Date.now() / 1000), payload: { subscription: { entity: { id: providerSubscriptionId, status: "active" } }, payment: { entity: { id: paymentId, subscription_id: providerSubscriptionId } } } }));
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  const send = (id: string, sig: string) => fetch(`http://127.0.0.1:${address.port}/api/v1/billing/webhooks/razorpay`, {
    method: "POST", headers: { "content-type": "application/json", "x-razorpay-event-id": id, "x-razorpay-signature": sig }, body,
  });
  try {
    assert.equal((await send(`bad_${eventId}`, "0".repeat(64))).status, 400);
    const absent = await pool.query(`SELECT 1 FROM billing_webhook_events WHERE "providerEventId"=$1`, [`bad_${eventId}`]);
    assert.equal(absent.rowCount, 0);
    assert.equal((await send(eventId, signature)).status, 202);
    const persisted = await pool.query<{ eventType: string; status: string }>(`SELECT "eventType",status FROM billing_webhook_events WHERE "providerEventId"=$1`, [eventId]);
    assert.equal(persisted.rowCount, 1);
    assert.equal(persisted.rows[0]?.eventType, "subscription.charged");
    assert.equal(persisted.rows[0]?.status, "RECEIVED");
    const sync = new RazorpayBillingWebhookSynchronizer(provider, () => testPolicy, true);
    const firstProcess = await inbox.processBatch(sync, { limit: 1, providerEventIds: [eventId] });
    assert.equal(firstProcess.processed, 1);
    const active = await pool.query(`SELECT status,version FROM organization_subscriptions WHERE id=$1`, [subscriptionId]);
    assert.deepEqual(active.rows[0], { status: "ACTIVE", version: 3 });
    const evidenceRows = await pool.query(`SELECT o."billingEnforced" enforced,o.status "organizationStatus",s.status,s."razorpaySubscriptionId" "providerSubscriptionId",s."currentPeriodStart",s."currentPeriodEnd",s."trialEndsAt",s."createdAt",pp.code "planCode",p.interval,p."amountMinor",p.currency,p."razorpayPlanId",p."isApproved" approved,p."effectiveFrom",p."effectiveUntil" FROM organization_subscriptions s JOIN organizations o ON o.id=s."organizationId" JOIN plan_prices p ON p.id=s."planPriceId" JOIN plans pp ON pp.id=p."planId" WHERE s.id=$1`, [subscriptionId]);
    const paymentRows = await pool.query(`SELECT "amountMinor","currency","providerCreatedAt","razorpayPaymentId" "providerPaymentId" FROM payment_transactions WHERE "subscriptionId"=$1 AND status='SUCCEEDED'`, [subscriptionId]);
    const invoiceJobs = await pool.query<{ application: string; status: string }>(`SELECT application,status FROM billing_invoice_reconciliation_jobs WHERE "organizationId"=$1 AND "paymentId" IN (SELECT id FROM payment_transactions WHERE "subscriptionId"=$2)`, [orgId, subscriptionId]);
    assert.deepEqual(invoiceJobs.rows, [{ application: "BIDMI_CORE", status: "PENDING" }]);
    assert.equal(evidenceRows.rows[0]?.status, "ACTIVE");
    assert.equal(hasEffectiveBillingEntitlement({
      enforced: evidenceRows.rows[0].enforced,
      organizationStatus: evidenceRows.rows[0].organizationStatus,
      subscription: { ...evidenceRows.rows[0], price: { planCode: evidenceRows.rows[0].planCode, interval: evidenceRows.rows[0].interval, amountMinor: evidenceRows.rows[0].amountMinor, currency: evidenceRows.rows[0].currency, razorpayPlanId: evidenceRows.rows[0].razorpayPlanId, approved: evidenceRows.rows[0].approved, effectiveFrom: evidenceRows.rows[0].effectiveFrom, effectiveUntil: evidenceRows.rows[0].effectiveUntil }, successfulPayments: paymentRows.rows },
    }, testPolicy, new Date()), true);
    assert.equal((await send(eventId, signature)).status, 200);
    assert.equal((await inbox.processBatch(sync, { limit: 1, providerEventIds: [eventId] })).processed, 0);
    const transitions = await pool.query(`SELECT count(*)::int count FROM subscription_history WHERE "subscriptionId"=$1 AND "idempotencyKey"=$2`, [subscriptionId, `razorpay-webhook:${eventId}`]);
    assert.equal(transitions.rows[0]?.count, 1);

    const wrongPlanPaymentId = `pay_${randomUUID().replaceAll("-", "")}`;
    const wrongPlanEventId = `evt_${randomUUID().replaceAll("-", "")}`;
    const wrongPlanPayload = { event: "payment.captured", created_at: Math.floor(Date.now() / 1000) + 1, payload: { subscription: { entity: { id: providerSubscriptionId, status: "active" } }, payment: { entity: { id: wrongPlanPaymentId, subscription_id: providerSubscriptionId } } } };
    await inbox.enqueueVerifiedEvent({ providerEventId: wrongPlanEventId, eventType: wrongPlanPayload.event, rawBodySha256: "c".repeat(64), payload: wrongPlanPayload });
    const wrongPlanProvider = { ...provider, fetchSubscription: async (id: string) => ({ subscriptionId: id, status: "active", planId: "plan_wrong_application", providerCustomerId }) };
    const wrongPlanResult = await inbox.processBatch(new RazorpayBillingWebhookSynchronizer(wrongPlanProvider), { limit: 1, providerEventIds: [wrongPlanEventId] });
    assert.equal(wrongPlanResult.quarantined, 1);
    assert.equal((await pool.query(`SELECT 1 FROM payment_transactions WHERE "razorpayPaymentId"=$1`, [wrongPlanPaymentId])).rowCount, 0);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
