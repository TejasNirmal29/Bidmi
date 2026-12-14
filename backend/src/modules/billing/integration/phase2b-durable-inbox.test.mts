import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool, type QueryResult } from "pg";
import express from "express";
import { createServer } from "node:http";
import { PostgresBillingWebhookProcessor, BillingWebhookQuarantineError } from "../services/durable-webhook-processor.mts";
import { PostgresBillingProviderOperationStore, ProviderOperationReconciliationRequiredError, ProviderOperationConflictError } from "../providers/razorpay/provider-operation-store.mts";
import { RazorpaySubscriptionOperationService } from "../providers/razorpay/provider-operation-service.mts";
import { RazorpayBillingWebhookSynchronizer } from "../services/razorpay-webhook-synchronizer.mts";
import { BillingReconciliationService } from "../services/billing-reconciliation.service.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { processEmailOutboxBatch } from "@/modules/notification/email-outbox.mts";
import { PrismaBillingRepository } from "../repositories/billing.repository.mts";
import { SubscriptionLifecycleService } from "../services/subscription-lifecycle.service.mts";
import { mountRazorpayWebhookRoute, readRazorpayWebhookRuntime } from "../providers/razorpay/webhook-runtime.mts";
import { hasEffectiveBillingEntitlement } from "../domain/entitlement-access.mts";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 10 }) : undefined;
after(async () => { await pool?.end(); });

async function createOrganization() {
  assert.ok(pool);
  const id = randomUUID();
  const planId = randomUUID();
  const now = new Date();
  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,$2,'Billing durable test',$3)`, [planId, `DURABLE_${id}`, now]);
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","updatedAt") VALUES ($1,'Billing durable',$2,$3,$4)`, [id, `billing-durable-${id}`, planId, now]);
  return id;
}

async function createWebhookBillingFixture(status: "ACTIVE" | "PAST_DUE" | "PENDING_AUTHORIZATION", billingEmail: string | null, contactEmail: string | null) {
  assert.ok(pool);
  const orgId = await createOrganization();
  await pool.query(`UPDATE organizations SET "billingEmail"=$2 WHERE id=$1`, [orgId, billingEmail]);
  const planId = (await pool.query<{ id: string }>(`SELECT "planId" AS id FROM organizations WHERE id=$1`, [orgId])).rows[0]!.id;
  const now = new Date();
  const customerId = randomUUID();
  const priceId = randomUUID();
  const subscriptionId = randomUUID();
  const providerSubscriptionId = `sub_${randomUUID().replaceAll("-", "")}`;
  const providerPlanId = `plan_test_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","contactEmail","updatedAt") VALUES ($1,$2,$3,$4)`, [customerId, orgId, contactEmail, now]);
  await pool.query(`INSERT INTO plan_prices (id,"planId",interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt") VALUES ($1,$2,'MONTH','INR',1000,true,$3,($4::timestamptz AT TIME ZONE 'UTC'),($4::timestamptz AT TIME ZONE 'UTC'))`, [priceId, planId, providerPlanId, now]);
  await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","razorpaySubscriptionId",status,"updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [subscriptionId, orgId, customerId, priceId, `lifecycle-${randomUUID()}`, providerSubscriptionId, status, now]);
  return { orgId, subscriptionId, providerSubscriptionId, providerPlanId };
}

async function approvedPolicyForWebhookFixture(fixture: Awaited<ReturnType<typeof createWebhookBillingFixture>>) {
  assert.ok(pool);
  const rows = await pool.query<{ code: string }>(`SELECT p.code FROM plans p JOIN organizations o ON o."planId"=p.id WHERE o.id=$1`, [fixture.orgId]);
  return {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [{ planCode: rows.rows[0]!.code, interval: "MONTH" as const, currency: "INR", amountMinor: 1000,
      razorpayPlanId: fixture.providerPlanId, approved: true, approvalRef: "test-fixture-only" }],
  };
}

function subscriptionEvent(event: string, providerSubscriptionId: string, createdAt: number, status?: string, paymentId?: string) {
  return {
    event,
    account_id: "acc_synthetictest",
    created_at: createdAt,
    payload: {
      subscription: { entity: { id: providerSubscriptionId, ...(status ? { status } : {}) } },
      ...(paymentId ? { payment: { entity: { id: paymentId, subscription_id: providerSubscriptionId } } } : {}),
    },
  };
}

test("provider operation reservation is concurrency-safe and ambiguous writes are never repeated", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const orgId = await createOrganization();
  const store = new PostgresBillingProviderOperationStore(pool);
  const fingerprint = "a".repeat(64);
  const reserve = () => store.reserve({ organizationId: orgId, product: "BIDMI_CORE", operationType: "SUBSCRIPTION_CREATE", idempotencyKey: "same-key", providerMode: "RAZORPAY_TEST", requestFingerprint: fingerprint });
  const results = await Promise.all([reserve(), reserve()]);
  assert.equal(results.filter((result) => result.created).length, 1);
  assert.equal(results.filter((result) => !result.created).length, 1);
  await assert.rejects(store.reserve({ organizationId: orgId, product: "BIDMI_CORE", operationType: "SUBSCRIPTION_CREATE", idempotencyKey: "same-key", providerMode: "RAZORPAY_TEST", requestFingerprint: "b".repeat(64) }), ProviderOperationConflictError);
  let providerCalls = 0;
  const provider = {
    createSubscription: async () => { providerCalls += 1; throw new Error("simulated timeout"); },
    fetchSubscription: async (subscriptionId: string) => ({ subscriptionId, status: "created" }),
    cancelSubscription: async (subscriptionId: string) => ({ subscriptionId, status: "active", currentPeriodStart: null, currentPeriodEnd: null, hasScheduledChanges: false, changeScheduledAt: null }),
  };
  const service = new RazorpaySubscriptionOperationService(store, provider, "razorpay_test");
  await assert.rejects(service.createSubscription({ organizationId: orgId, razorpayPlanId: "plan_test", totalCount: 12, idempotencyKey: "ambiguous-create" }));
  await assert.rejects(service.createSubscription({ organizationId: orgId, razorpayPlanId: "plan_test", totalCount: 12, idempotencyKey: "ambiguous-create" }), ProviderOperationReconciliationRequiredError);
  assert.equal(providerCalls, 1);
  const unresolved = await pool.query(`SELECT state,"reconciliationStatus","attemptCount" FROM billing_provider_operations WHERE "organizationId"=$1 AND "idempotencyKey"='ambiguous-create'`, [orgId]);
  assert.deepEqual(unresolved.rows[0], { state: "AMBIGUOUS", reconciliationStatus: "PENDING", attemptCount: 1 });
  await pool.query(`UPDATE billing_provider_operations SET state='FAILED',"reconciliationStatus"='NOT_REQUIRED' WHERE "organizationId"=$1`, [orgId]);
});

test("Platform reconciliation reattaches a provider subscription after local attachment failure without a second create", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const fixture = await createWebhookBillingFixture("PENDING_AUTHORIZATION", null, null);
  const keyRow = await pool.query<{ idempotencyKey: string }>(`SELECT "idempotencyKey" FROM organization_subscriptions WHERE id=$1`, [fixture.subscriptionId]);
  const idempotencyKey = keyRow.rows[0]!.idempotencyKey;
  await pool.query(`UPDATE organization_subscriptions SET "razorpaySubscriptionId"=NULL WHERE id=$1`, [fixture.subscriptionId]);
  const store = new PostgresBillingProviderOperationStore(pool);
  const reservation = await store.reserve({ organizationId: fixture.orgId, product: "BIDMI_CORE", operationType: "SUBSCRIPTION_CREATE",
    idempotencyKey, providerMode: "RAZORPAY_TEST", requestFingerprint: "d".repeat(64) });
  await store.markSubmitted(reservation.operation.id);
  await store.markSucceeded(reservation.operation.id, fixture.providerSubscriptionId);
  await store.requireSubscriptionAttachmentReconciliation(reservation.operation.id, "synthetic local attach failure");

  let createCalls = 0;
  const provider = {
    createSubscription: async () => { createCalls += 1; throw new Error("must not create during reconciliation"); },
    fetchSubscription: async (subscriptionId: string) => ({
      subscriptionId, status: "active", planId: fixture.providerPlanId,
      currentPeriodStart: new Date(Date.now() - 60_000), currentPeriodEnd: new Date(Date.now() + 86_400_000),
      hasScheduledChanges: false, changeScheduledAt: null,
    }),
    fetchPayment: async () => { throw new Error("no payment expected"); },
    findCustomer: async () => { throw new Error("no customer expected"); },
  };
  const reconciliation = new BillingReconciliationService(pool, provider as never, "RAZORPAY_TEST", "BIDMI_CORE");
  const run = await reconciliation.runOnce(10);
  assert.ok(run.scannedCount >= 1);
  assert.equal(createCalls, 0);
  const recovered = await pool.query<{ razorpaySubscriptionId: string | null; status: string }>(
    `SELECT "razorpaySubscriptionId",status::text AS status FROM organization_subscriptions WHERE id=$1`, [fixture.subscriptionId]);
  assert.equal(recovered.rows[0]?.razorpaySubscriptionId, fixture.providerSubscriptionId);
  assert.equal(recovered.rows[0]?.status, "PENDING_AUTHORIZATION", "provider subscription attachment must not grant paid access");
  // Keep this synthetic fixture from being reprocessed by later reconciliation tests.
  await pool.query(`UPDATE billing_provider_operations SET state='SUCCEEDED',"reconciliationStatus"='RECONCILED' WHERE "organizationId"=$1 AND "idempotencyKey"=$2`, [fixture.orgId, idempotencyKey]);
});

test("webhook arriving before local provider ID attachment safely correlates the exact tenant operation", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const fixture = await createWebhookBillingFixture("PENDING_AUTHORIZATION", null, null);
  const idempotencyKey = (await pool.query<{ idempotencyKey: string }>(`SELECT "idempotencyKey" FROM organization_subscriptions WHERE id=$1`, [fixture.subscriptionId])).rows[0]!.idempotencyKey;
  await pool.query(`UPDATE organization_subscriptions SET "razorpaySubscriptionId"=NULL WHERE id=$1`, [fixture.subscriptionId]);
  const store = new PostgresBillingProviderOperationStore(pool);
  const operation = await store.reserve({ organizationId: fixture.orgId, product: "BIDMI_CORE", operationType: "SUBSCRIPTION_CREATE",
    idempotencyKey, providerMode: "RAZORPAY_TEST", requestFingerprint: "e".repeat(64) });
  await store.markSubmitted(operation.operation.id);
  await store.markSucceeded(operation.operation.id, fixture.providerSubscriptionId);
  await store.requireSubscriptionAttachmentReconciliation(operation.operation.id, "synthetic local attach failure");
  const inbox = new PostgresBillingWebhookProcessor(pool);
  const provider = {
    fetchSubscription: async (subscriptionId: string) => ({ subscriptionId, status: "created", planId: fixture.providerPlanId }),
    fetchPayment: async () => { throw new Error("no payment expected"); },
  };
  const payload = { event: "subscription.authenticated", created_at: Math.floor(Date.now() / 1000), payload: { subscription: { entity: { id: fixture.providerSubscriptionId, status: "created" } } } };
  await inbox.enqueueVerifiedEvent({ providerEventId: `evt_${randomUUID().replaceAll("-", "")}`, eventType: payload.event, rawBodySha256: "f".repeat(64), payload });
  const result = await inbox.processBatch(new RazorpayBillingWebhookSynchronizer(provider), { limit: 1 });
  assert.equal(result.processed, 1);
  const linked = await pool.query<{ razorpaySubscriptionId: string | null; status: string }>(`SELECT "razorpaySubscriptionId",status::text AS status FROM organization_subscriptions WHERE id=$1`, [fixture.subscriptionId]);
  assert.equal(linked.rows[0]?.razorpaySubscriptionId, fixture.providerSubscriptionId);
  assert.equal(linked.rows[0]?.status, "PENDING_AUTHORIZATION", "authenticated webhook alone must not grant paid access");
});

test("durable inbox deduplicates, leases with skip-locked semantics, retries and quarantines", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const inboxA = new PostgresBillingWebhookProcessor(pool);
  const inboxB = new PostgresBillingWebhookProcessor(pool);
  const eventId = `evt_${randomUUID().replaceAll("-", "")}`;
  const event = { providerEventId: eventId, eventType: "payment.captured", rawBodySha256: "c".repeat(64), payload: { event: "payment.captured", created_at: 1 } };
  assert.equal(await inboxA.enqueueVerifiedEvent(event), "accepted");
  assert.equal(await inboxB.enqueueVerifiedEvent(event), "duplicate");
  const unsupportedEventId = `evt_${randomUUID().replaceAll("-", "")}`;
  await inboxA.enqueueVerifiedEvent({ ...event, providerEventId: unsupportedEventId, eventType: "customer.deleted", payload: { event: "customer.deleted" }, quarantineCode: "UNSUPPORTED_EVENT" });
  const unsupported = await pool.query<{ status: string; diagnosticsCode: string }>(`SELECT status,"diagnosticsCode" FROM billing_webhook_events WHERE "providerEventId"=$1`, [unsupportedEventId]);
  assert.deepEqual(unsupported.rows[0], { status: "QUARANTINED", diagnosticsCode: "UNSUPPORTED_EVENT" });
  const [claimA, claimB] = await Promise.all([inboxA.claim(1, 30), inboxB.claim(1, 30)]);
  const claims = [...claimA, ...claimB];
  assert.equal(claims.length, 1);

  const claimed = claims[0]!;
  await pool.query(`UPDATE billing_webhook_events SET "leaseExpiresAt"=now()-interval '1 second' WHERE id=$1`, [claimed.id]);
  const recovered = await inboxB.claim(1, 30);
  assert.equal(recovered.length, 1);
  assert.notEqual(recovered[0]?.leaseToken, claimed.leaseToken);
  const rollbackEventId = `evt_${randomUUID().replaceAll("-", "")}`;
  const rollbackRunId = randomUUID();
  await inboxA.enqueueVerifiedEvent({ ...event, providerEventId: rollbackEventId });
  const result = await inboxA.processBatch({ prepare: async () => ({
    kind: "apply",
    apply: async (client) => {
      await client.query(`INSERT INTO reconciliation_runs (id,status,"startedAt") VALUES ($1,'RUNNING',now())`, [rollbackRunId]);
      throw new Error("simulated worker crash before commit");
    },
  }) }, { limit: 1, maxAttempts: 1 });
  assert.equal(result.claimed, 1);
  assert.equal(result.quarantined, 1);
  const row = await pool.query(`SELECT status,"attemptCount" FROM billing_webhook_events WHERE "providerEventId"=$1`, [rollbackEventId]);
  assert.deepEqual(row.rows[0], { status: "QUARANTINED", attemptCount: 1 });
  const rolledBackRows = await pool.query(`SELECT id FROM reconciliation_runs WHERE id=$1`, [rollbackRunId]);
  assert.equal(rolledBackRows.rowCount, 0);

  const quarantineEventId = `evt_${randomUUID().replaceAll("-", "")}`;
  await inboxA.enqueueVerifiedEvent({ ...event, providerEventId: quarantineEventId });
  const quarantineResult = await inboxA.processBatch({ prepare: async () => ({ kind: "quarantine", diagnosticsCode: "UNKNOWN_EVENT_STATE" }) });
  assert.equal(quarantineResult.quarantined, 1);

  const retryEventId = `evt_${randomUUID().replaceAll("-", "")}`;
  await inboxA.enqueueVerifiedEvent({ ...event, providerEventId: retryEventId });
  const firstAttempt = await inboxA.processBatch({ prepare: async () => { throw new Error("transient worker failure"); } }, { maxAttempts: 3 });
  assert.equal(firstAttempt.retried, 1);
  await pool.query(`UPDATE billing_webhook_events SET "nextAttemptAt"=now()-interval '1 second' WHERE "providerEventId"=$1`, [retryEventId]);
  const secondAttempt = await inboxA.processBatch({ prepare: async () => ({ kind: "apply", apply: async () => undefined }) }, { maxAttempts: 3 });
  assert.equal(secondAttempt.processed, 1);
  const retryState = await pool.query(`SELECT status,"attemptCount" FROM billing_webhook_events WHERE "providerEventId"=$1`, [retryEventId]);
  assert.deepEqual(retryState.rows[0], { status: "PROCESSED", attemptCount: 2 });
  await pool.query(`UPDATE billing_webhook_events SET status='QUARANTINED',"leaseToken"=NULL,"leaseExpiresAt"=NULL WHERE "providerEventId"=$1`, [eventId]);
});

test("synchronizer deduplicates payments and keeps activation behind commercial approval", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const orgId = await createOrganization();
  const planRows = await pool.query<{ id: string }>(`SELECT "planId" AS id FROM organizations WHERE id=$1`, [orgId]);
  const planId = planRows.rows[0]!.id;
  const now = new Date();
  const customerId = randomUUID();
  const priceId = randomUUID();
  const subscriptionId = randomUUID();
  const providerSubscriptionId = `sub_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [customerId, orgId, now]);
  await pool.query(`INSERT INTO plan_prices (id,"planId",interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt") VALUES ($1,$2,'MONTH','INR',1000,true,'plan_test_phase2b',($3::timestamptz AT TIME ZONE 'UTC'),($3::timestamptz AT TIME ZONE 'UTC'))`, [priceId, planId, now]);
  await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","razorpaySubscriptionId","updatedAt") VALUES ($1,$2,$3,$4,'webhook-test',$5,$6)`, [subscriptionId, orgId, customerId, priceId, providerSubscriptionId, now]);
  const addOnSubscriptionId = randomUUID();
  await pool.query(`INSERT INTO iravya_procurement_subscriptions (id,"organizationId",status,tier,"monthlyRequestLimit","catalogIndustries","defaultIndustry","startsAt","updatedAt") VALUES ($1,$2,'ACTIVE','GOLD',25,ARRAY['Manufacturing'],'Manufacturing',$3,$3)`, [addOnSubscriptionId, orgId, now]);
  const paymentId = `pay_${randomUUID().replaceAll("-", "")}`;
  let providerStatus = "created";
  const authorizedCustomerId = `cust_${randomUUID().replaceAll("-", "")}`;
  let paymentSubscriptionId: string | null = providerSubscriptionId;
  const provider = {
    fetchSubscription: async (id: string) => ({ subscriptionId: id, status: providerStatus, planId: "plan_test_phase2b", providerCustomerId: providerStatus === "authenticated" ? authorizedCustomerId : null }),
    fetchPayment: async (id: string) => ({ id, status: "captured", amount: 1000, currency: "INR", subscription_id: paymentSubscriptionId ?? undefined, createdAt: new Date() }),
  };
  const inbox = new PostgresBillingWebhookProcessor(pool);
  const synchronizer = new RazorpayBillingWebhookSynchronizer(provider);
  const payload = { event: "payment.captured", created_at: Math.floor(Date.now() / 1000), payload: {
    subscription: { entity: { id: providerSubscriptionId, status: "created" } },
    payment: { entity: { id: paymentId, subscription_id: providerSubscriptionId } },
  } };
  for (const providerEventId of [`evt_${randomUUID().replaceAll("-", "")}`, `evt_${randomUUID().replaceAll("-", "")}`]) {
    await inbox.enqueueVerifiedEvent({ providerEventId, eventType: payload.event, rawBodySha256: "d".repeat(64), payload });
    const processed = await inbox.processBatch(synchronizer, { limit: 1 });
    assert.equal(processed.processed, 1);
  }
  const payments = await pool.query<{ count: number; status: string }>(`SELECT count(*)::int AS count,min(status::text) AS status FROM payment_transactions WHERE "organizationId"=$1 AND "razorpayPaymentId"=$2`, [orgId, paymentId]);
  assert.deepEqual(payments.rows[0], { count: 1, status: "SUCCEEDED" });

  const activationEventId = `evt_${randomUUID().replaceAll("-", "")}`;
  providerStatus = "authenticated";
  await inbox.enqueueVerifiedEvent({
    providerEventId: activationEventId,
    eventType: "subscription.activated",
    rawBodySha256: "e".repeat(64),
    payload: { event: "subscription.activated", created_at: Math.floor(Date.now() / 1000) + 1, payload: { subscription: { entity: { id: providerSubscriptionId, status: "authenticated" } } } },
  });
  const activation = await inbox.processBatch(synchronizer, { limit: 1 });
  assert.equal(activation.processed, 1, "verified activation evidence is recorded while policy keeps subscription pending");
  const mappedCustomer = await pool.query<{ razorpayCustomerId: string | null }>(`SELECT "razorpayCustomerId" FROM billing_customers WHERE id=$1 AND "organizationId"=$2`, [customerId, orgId]);
  assert.equal(mappedCustomer.rows[0]?.razorpayCustomerId, authorizedCustomerId, "provider customer ID returned after authorization maps to the subscription's tenant billing row");

  const otherOrgId = await createOrganization();
  const otherPlanId = (await pool.query<{ id: string }>(`SELECT "planId" AS id FROM organizations WHERE id=$1`, [otherOrgId])).rows[0]!.id;
  const otherCustomerId = randomUUID();
  const otherPriceId = randomUUID();
  const otherSubscriptionId = randomUUID();
  const otherProviderSubscriptionId = `sub_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [otherCustomerId, otherOrgId, now]);
  await pool.query(`INSERT INTO plan_prices (id,"planId",interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt") VALUES ($1,$2,'MONTH','INR',1000,true,'plan_test_cross_tenant',($3::timestamptz AT TIME ZONE 'UTC'),($3::timestamptz AT TIME ZONE 'UTC'))`, [otherPriceId, otherPlanId, now]);
  await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","razorpaySubscriptionId","updatedAt") VALUES ($1,$2,$3,$4,'cross-tenant-map',$5,$6)`, [otherSubscriptionId, otherOrgId, otherCustomerId, otherPriceId, otherProviderSubscriptionId, now]);
  const collisionEventId = `evt_${randomUUID().replaceAll("-", "")}`;
  await inbox.enqueueVerifiedEvent({
    providerEventId: collisionEventId,
    eventType: "subscription.authenticated",
    rawBodySha256: "7".repeat(64),
    payload: { event: "subscription.authenticated", created_at: Math.floor(Date.now() / 1000) + 2, payload: { subscription: { entity: { id: otherProviderSubscriptionId } } } },
  });
  const collision = await inbox.processBatch(synchronizer, { limit: 1 });
  assert.equal(collision.quarantined, 1, "a provider customer already mapped to another tenant is quarantined");
  const otherMapping = await pool.query<{ razorpayCustomerId: string | null }>(`SELECT "razorpayCustomerId" FROM billing_customers WHERE id=$1 AND "organizationId"=$2`, [otherCustomerId, otherOrgId]);
  assert.equal(otherMapping.rows[0]?.razorpayCustomerId, null);
  const state = await pool.query<{ status: string; version: number; planId: string }>(`
    SELECT s.status,s.version,o."planId" FROM organization_subscriptions s JOIN organizations o ON o.id=s."organizationId" WHERE s.id=$1
  `, [subscriptionId]);
  assert.deepEqual(state.rows[0], { status: "PENDING_AUTHORIZATION", version: 1, planId });

  const unknownProviderSubscriptionId = `sub_${randomUUID().replaceAll("-", "")}`;
  const unknownOwnerEventId = `evt_${randomUUID().replaceAll("-", "")}`;
  await inbox.enqueueVerifiedEvent({
    providerEventId: unknownOwnerEventId,
    eventType: "subscription.activated",
    rawBodySha256: "9".repeat(64),
    payload: { event: "subscription.activated", created_at: Math.floor(Date.now() / 1000) + 3, payload: { subscription: { entity: { id: unknownProviderSubscriptionId, status: "active" } } } },
  });
  const unknownOwner = await inbox.processBatch(synchronizer, { limit: 1 });
  assert.equal(unknownOwner.quarantined, 1, "unmapped provider subscription IDs must not be assumed to belong to Core");
  const addOn = await pool.query<{ status: string; tier: string }>(`SELECT status,tier FROM iravya_procurement_subscriptions WHERE id=$1`, [addOnSubscriptionId]);
  assert.deepEqual(addOn.rows[0], { status: "ACTIVE", tier: "GOLD" });
  const coreAfterUnknown = await pool.query<{ status: string; version: number }>(`SELECT status,version FROM organization_subscriptions WHERE id=$1`, [subscriptionId]);
  assert.deepEqual(coreAfterUnknown.rows[0], { status: "PENDING_AUTHORIZATION", version: 1 });

  paymentSubscriptionId = unknownProviderSubscriptionId;
  const mismatchPaymentId = `pay_${randomUUID().replaceAll("-", "")}`;
  const mismatchEventId = `evt_${randomUUID().replaceAll("-", "")}`;
  await inbox.enqueueVerifiedEvent({
    providerEventId: mismatchEventId,
    eventType: "payment.captured",
    rawBodySha256: "8".repeat(64),
    payload: { event: "payment.captured", created_at: Math.floor(Date.now() / 1000) + 4, payload: {
      subscription: { entity: { id: providerSubscriptionId, status: "created" } },
      payment: { entity: { id: mismatchPaymentId, subscription_id: providerSubscriptionId } },
    } },
  });
  const mismatchedPayment = await inbox.processBatch(synchronizer, { limit: 1 });
  assert.equal(mismatchedPayment.quarantined, 1, "a provider payment referencing another subscription cannot update a Core subscription");
  const mismatchedPaymentRows = await pool.query(`SELECT id FROM payment_transactions WHERE "razorpayPaymentId"=$1`, [mismatchPaymentId]);
  assert.equal(mismatchedPaymentRows.rowCount, 0);
});

test("verified subscription renewals notify once per distinct provider period and replay safely", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const primaryRecipient = `billing-${randomUUID().slice(0, 8)}@example.invalid`;
  const fallbackRecipient = `fallback-${randomUUID().slice(0, 8)}@example.invalid`;
  const fixture = await createWebhookBillingFixture("PAST_DUE", primaryRecipient, fallbackRecipient);
  const now = Date.now();
  let period = 0;
  const provider = {
    fetchSubscription: async (id: string) => ({
      subscriptionId: id,
      planId: fixture.providerPlanId,
      status: "active",
      currentPeriodStart: new Date(now + period * 30 * 86400_000),
      currentPeriodEnd: new Date(now + (period + 1) * 30 * 86400_000),
      hasScheduledChanges: false,
      changeScheduledAt: null,
    }),
    fetchPayment: async (id: string) => ({ id, status: "captured", amount: 1000, currency: "INR", subscription_id: fixture.providerSubscriptionId, createdAt: new Date(now + period * 30 * 86_400_000 + 1) }),
  };
  const inbox = new PostgresBillingWebhookProcessor(pool);
  const synchronizer = new RazorpayBillingWebhookSynchronizer(provider, () => APPROVED_TEST_COMMERCIAL_POLICY, true);
  for (let index = 0; index < 2; index += 1) {
    period = index;
    const providerEventId = `evt_${randomUUID().replaceAll("-", "")}`;
    const paymentId = `pay_${randomUUID().replaceAll("-", "")}`;
    const payload = { event: "subscription.charged", created_at: Math.floor(Date.now() / 1000) + index, payload: {
      subscription: { entity: { id: fixture.providerSubscriptionId, status: "active" } },
      payment: { entity: { id: paymentId, subscription_id: fixture.providerSubscriptionId } },
    } };
    assert.equal(await inbox.enqueueVerifiedEvent({ providerEventId, eventType: payload.event, rawBodySha256: "b".repeat(64), payload }), "accepted");
    assert.equal((await inbox.processBatch(synchronizer, { limit: 1 })).processed, 1);
    assert.equal(await inbox.enqueueVerifiedEvent({ providerEventId, eventType: payload.event, rawBodySha256: "b".repeat(64), payload }), "duplicate");
  }
  const rows = await pool.query<{ template: string; recipient: string; organizationId: string; idempotencyKey: string; status: string }>(`
    SELECT template,recipient,"organizationId","idempotencyKey",status FROM email_outbox
    WHERE "organizationId"=$1 AND template='RENEWAL_SUCCEEDED' ORDER BY "createdAt","id"
  `, [fixture.orgId]);
  assert.equal(rows.rowCount, 2, "each distinct verified renewal period receives one notification");
  assert.deepEqual(rows.rows.map((row) => row.recipient), [primaryRecipient, primaryRecipient]);
  assert.ok(rows.rows.every((row) => row.organizationId === fixture.orgId && row.status === "PENDING"));
  assert.equal(new Set(rows.rows.map((row) => row.idempotencyKey)).size, 2, "each provider billing period has its own email key");
  assert.ok(rows.rows.every((row) => row.idempotencyKey.startsWith(`billing-renewal:${fixture.subscriptionId}:`)));
  const subscription = await pool.query<{ status: string }>(`SELECT status FROM organization_subscriptions WHERE id=$1 AND "organizationId"=$2`, [fixture.subscriptionId, fixture.orgId]);
  assert.equal(subscription.rows[0]?.status, "ACTIVE");
  const payments = await pool.query<{ count: number; status: string }>(`SELECT count(*)::int AS count,min(status::text) AS status FROM payment_transactions WHERE "organizationId"=$1 AND "subscriptionId"=$2`, [fixture.orgId, fixture.subscriptionId]);
  assert.deepEqual(payments.rows[0], { count: 2, status: "SUCCEEDED" });
  const delivered: string[] = [];
  const delivery = await processEmailOutboxBatch(async (message) => { delivered.push(message.template); }, 100, undefined, { idempotencyKeys: rows.rows.map((row) => row.idempotencyKey) });
  assert.ok(delivery.sent >= 2);
  assert.equal(delivered.filter((template) => template === "RENEWAL_SUCCEEDED").length, 2);
  const sent = await pool.query<{ count: number }>(`SELECT count(*)::int AS count FROM email_outbox WHERE "organizationId"=$1 AND template='RENEWAL_SUCCEEDED' AND status='SENT'`, [fixture.orgId]);
  assert.equal(sent.rows[0]?.count, 2);
});

test("Finance-pending renewal capture is retained, cannot restore access, and queues durable invoice work", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const fixture = await createWebhookBillingFixture("PAST_DUE", `finance-renewal-${randomUUID().slice(0, 8)}@example.invalid`, null);
  const oldPeriodStart = new Date("2026-10-01T00:00:00.000Z");
  const oldPeriodEnd = new Date("2026-11-01T00:00:00.000Z");
  await pool.query(`UPDATE organization_subscriptions SET "currentPeriodStart"=$2,"currentPeriodEnd"=$3 WHERE id=$1`,
    [fixture.subscriptionId, oldPeriodStart, oldPeriodEnd]);
  const approvedPolicy = await approvedPolicyForWebhookFixture(fixture);
  const financePendingPolicy = { ...approvedPolicy, tax: { ...approvedPolicy.tax, approved: false } };
  const nowSeconds = Math.floor(Date.now() / 1000);
  const nextPeriodStart = new Date(nowSeconds * 1000);
  const nextPeriodEnd = new Date(nowSeconds * 1000 + 30 * 86_400_000);
  const paymentId = `pay_${randomUUID().replaceAll("-", "")}`;
  const provider = {
    fetchSubscription: async (id: string) => ({ subscriptionId: id, status: "active", planId: fixture.providerPlanId,
      currentPeriodStart: nextPeriodStart, currentPeriodEnd: nextPeriodEnd }),
    fetchPayment: async (id: string) => ({ id, status: "captured", amount: 1000, currency: "INR",
      subscription_id: fixture.providerSubscriptionId, createdAt: nextPeriodStart }),
  };
  const synchronizer = new RazorpayBillingWebhookSynchronizer(provider, () => financePendingPolicy, true);
  const inbox = new PostgresBillingWebhookProcessor(pool);
  const eventIds = [`evt_${randomUUID().replaceAll("-", "")}`, `evt_${randomUUID().replaceAll("-", "")}`];
  for (const [index, providerEventId] of eventIds.entries()) {
    const payload = subscriptionEvent("subscription.charged", fixture.providerSubscriptionId, nowSeconds + index, "active", paymentId);
    await inbox.enqueueVerifiedEvent({ providerEventId, eventType: payload.event, rawBodySha256: String(index + 1).repeat(64), payload });
    assert.equal((await inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [providerEventId] })).processed, 1);
  }

  const [subscription, payment, invoiceJobs, audit, emails, inboxRows] = await Promise.all([
    pool.query<{ status: string; currentPeriodStart: Date; currentPeriodEnd: Date }>(
      `SELECT status::text AS status,"currentPeriodStart","currentPeriodEnd" FROM organization_subscriptions WHERE id=$1`, [fixture.subscriptionId]),
    pool.query(`SELECT id,status::text AS status FROM payment_transactions WHERE "organizationId"=$1 AND "razorpayPaymentId"=$2`, [fixture.orgId, paymentId]),
    pool.query(`SELECT id FROM billing_invoice_reconciliation_jobs WHERE "organizationId"=$1 AND "paymentId"=(SELECT id FROM payment_transactions WHERE "razorpayPaymentId"=$2)`, [fixture.orgId, paymentId]),
    pool.query(`SELECT id FROM billing_audit_logs WHERE "organizationId"=$1 AND action='CORE_PAYMENT_RECOVERY_FINANCE_POLICY_PENDING' AND "entityId"=$2`, [fixture.orgId, fixture.subscriptionId]),
    pool.query(`SELECT id FROM email_outbox WHERE "organizationId"=$1 AND template='RENEWAL_SUCCEEDED'`, [fixture.orgId]),
    pool.query<{ status: string }>(`SELECT status::text AS status FROM billing_webhook_events WHERE "providerEventId"=ANY($1::text[])`, [eventIds]),
  ]);
  assert.equal(subscription.rows[0]?.status, "PAST_DUE");
  assert.equal(subscription.rows[0]?.currentPeriodStart.getTime(), oldPeriodStart.getTime(), "unapproved recovery must not replace the paid-through period snapshot");
  assert.equal(subscription.rows[0]?.currentPeriodEnd.getTime(), oldPeriodEnd.getTime());
  assert.equal(payment.rowCount, 1, "duplicate renewal events must retain one payment record");
  assert.equal(payment.rows[0]?.status, "SUCCEEDED");
  assert.equal(invoiceJobs.rowCount, 1, "captured payment must retain invoice reconciliation work while Finance policy blocks issuance");
  assert.equal(audit.rowCount, 2, "each accepted recovery event records the Finance blocker and provider period evidence");
  assert.equal(emails.rowCount, 0, "blocked recovery must not send a renewal-succeeded notification");
  assert.deepEqual(inboxRows.rows.map((row) => row.status), ["PROCESSED", "PROCESSED"]);
});

test("verified payment failure moves active subscription to past due without granting paid access and queues one failure email", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const recipient = `failure-${randomUUID().slice(0, 8)}@example.invalid`;
  const fixture = await createWebhookBillingFixture("ACTIVE", "not an email", recipient);
  const paymentId = `pay_${randomUUID().replaceAll("-", "")}`;
  const providerEventId = `evt_${randomUUID().replaceAll("-", "")}`;
  const provider = {
    fetchSubscription: async (id: string) => ({ subscriptionId: id, status: "active", planId: fixture.providerPlanId, currentPeriodStart: null, currentPeriodEnd: null, hasScheduledChanges: false, changeScheduledAt: null }),
    fetchPayment: async (id: string) => ({ id, status: "failed", amount: 1000, currency: "INR", subscription_id: fixture.providerSubscriptionId, createdAt: new Date() }),
  };
  const inbox = new PostgresBillingWebhookProcessor(pool);
  const synchronizer = new RazorpayBillingWebhookSynchronizer(provider, () => APPROVED_TEST_COMMERCIAL_POLICY);
  const payload = { event: "payment.failed", created_at: Math.floor(Date.now() / 1000), payload: {
    subscription: { entity: { id: fixture.providerSubscriptionId, status: "active" } },
    payment: { entity: { id: paymentId, subscription_id: fixture.providerSubscriptionId } },
  } };
  assert.equal(await inbox.enqueueVerifiedEvent({ providerEventId, eventType: payload.event, rawBodySha256: "f".repeat(64), payload }), "accepted");
  assert.equal((await inbox.processBatch(synchronizer, { limit: 1 })).processed, 1);
  assert.equal(await inbox.enqueueVerifiedEvent({ providerEventId, eventType: payload.event, rawBodySha256: "f".repeat(64), payload }), "duplicate");
  const subscription = await pool.query<{ status: string }>(`SELECT status FROM organization_subscriptions WHERE id=$1 AND "organizationId"=$2`, [fixture.subscriptionId, fixture.orgId]);
  assert.equal(subscription.rows[0]?.status, "PAST_DUE", "failed payment must not leave paid subscription active");
  const payment = await pool.query<{ status: string }>(`SELECT status FROM payment_transactions WHERE "razorpayPaymentId"=$1 AND "organizationId"=$2`, [paymentId, fixture.orgId]);
  assert.equal(payment.rows[0]?.status, "FAILED");
  const repositoryReplay = await new SubscriptionLifecycleService(new PrismaBillingRepository()).transition({
    organizationId: fixture.orgId,
    subscriptionId: fixture.subscriptionId,
    targetStatus: "PAST_DUE",
    expectedVersion: 1,
    idempotencyKey: `razorpay-webhook:${providerEventId}`,
    context: { source: "PROVIDER_WEBHOOK" },
  });
  assert.equal(repositoryReplay.replayed, true, "repository and webhook paths share the transition identity");
  const rows = await pool.query<{ template: string; recipient: string; organizationId: string; idempotencyKey: string; status: string }>(`SELECT template,recipient,"organizationId","idempotencyKey",status FROM email_outbox WHERE "organizationId"=$1 AND template='PAYMENT_FAILED'`, [fixture.orgId]);
  assert.equal(rows.rowCount, 1);
  assert.deepEqual(rows.rows[0], { template: "PAYMENT_FAILED", recipient, organizationId: fixture.orgId, idempotencyKey: `billing-payment-failed:${paymentId}`, status: "PENDING" });
  const delivered: string[] = [];
  await processEmailOutboxBatch(async (message) => { delivered.push(message.template); }, 100, undefined, { idempotencyKeys: [rows.rows[0]!.idempotencyKey] });
  assert.equal(delivered.filter((template) => template === "PAYMENT_FAILED").length, 1);
  const sent = await pool.query<{ status: string }>(`SELECT status FROM email_outbox WHERE "organizationId"=$1 AND template='PAYMENT_FAILED' AND "idempotencyKey"=$2`, [fixture.orgId, `billing-payment-failed:${paymentId}`]);
  assert.equal(sent.rows[0]?.status, "SENT");
});

test("billing recipient fallback selects only valid active billing admins in the owning organization and emits a redacted diagnostic otherwise", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const selectedRecipient = `buyer-${randomUUID().slice(0, 8)}@example.invalid`;
  const buyerFixture = await createWebhookBillingFixture("ACTIVE", null, null);
  await pool.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","createdAt","updatedAt") VALUES ($1,$2,'Billing admin','not-a-real-password-hash','BUYER','PROCUREMENT_ADMIN',$3,now(),now())`, [randomUUID(), selectedRecipient, buyerFixture.orgId]);

  const noRecipientFixture = await createWebhookBillingFixture("ACTIVE", "malformed billing address", null);
  await pool.query(`INSERT INTO users (id,email,name,"passwordHash",role,"organizationId","isActive","createdAt","updatedAt") VALUES ($1,$2,'Inactive billing buyer','not-a-real-password-hash','BUYER',$3,false,now(),now())`, [randomUUID(), `inactive-${randomUUID().slice(0, 8)}@example.invalid`, noRecipientFixture.orgId]);
  const foreignOrgId = await createOrganization();
  const foreignRecipient = `foreign-${randomUUID().slice(0, 8)}@example.invalid`;
  await pool.query(`INSERT INTO users (id,email,name,"passwordHash",role,"organizationId","createdAt","updatedAt") VALUES ($1,$2,'Foreign billing buyer','not-a-real-password-hash','BUYER',$3,now(),now())`, [randomUUID(), foreignRecipient, foreignOrgId]);

  const inbox = new PostgresBillingWebhookProcessor(pool);
  const paymentOwners = new Map<string, string>();
  const providerPlans = new Map<string, string>();
  const provider = {
    fetchSubscription: async (id: string) => ({ subscriptionId: id, status: "active", planId: providerPlans.get(id) ?? "", currentPeriodStart: null, currentPeriodEnd: null, hasScheduledChanges: false, changeScheduledAt: null }),
    fetchPayment: async (id: string) => ({ id, status: "failed", amount: 1000, currency: "INR", subscription_id: paymentOwners.get(id), createdAt: new Date() }),
  };
  const synchronizer = new RazorpayBillingWebhookSynchronizer(provider, () => APPROVED_TEST_COMMERCIAL_POLICY);
  const processFailure = async (fixture: typeof buyerFixture) => {
    const eventId = `evt_${randomUUID().replaceAll("-", "")}`;
    const paymentId = `pay_${randomUUID().replaceAll("-", "")}`;
    paymentOwners.set(paymentId, fixture.providerSubscriptionId);
    providerPlans.set(fixture.providerSubscriptionId, fixture.providerPlanId);
    const payload = { event: "payment.failed", created_at: Math.floor(Date.now() / 1000), payload: {
      subscription: { entity: { id: fixture.providerSubscriptionId, status: "active" } },
      payment: { entity: { id: paymentId, subscription_id: fixture.providerSubscriptionId } },
    } };
    await inbox.enqueueVerifiedEvent({ providerEventId: eventId, eventType: payload.event, rawBodySha256: "a".repeat(64), payload });
    return { eventId, result: await inbox.processBatch(synchronizer, { limit: 1 }) };
  };

  const buyerEvent = await processFailure(buyerFixture);
  assert.equal(buyerEvent.result.processed, 1);
  const buyerOutbox = await pool.query<{ recipient: string; organizationId: string }>(`SELECT recipient,"organizationId" FROM email_outbox WHERE "organizationId"=$1 AND template='PAYMENT_FAILED'`, [buyerFixture.orgId]);
  assert.deepEqual(buyerOutbox.rows, [{ recipient: selectedRecipient, organizationId: buyerFixture.orgId }]);

  const missingEvent = await processFailure(noRecipientFixture);
  assert.equal(missingEvent.result.processed, 1, "missing recipient does not roll back verified billing state");
  const missingOutbox = await pool.query(`SELECT id FROM email_outbox WHERE "organizationId"=$1 AND template='PAYMENT_FAILED'`, [noRecipientFixture.orgId]);
  assert.equal(missingOutbox.rowCount, 0);
  const diagnostic = await pool.query<{ details: Record<string, unknown> }>(`SELECT details FROM billing_audit_logs WHERE "organizationId"=$1 AND action='BILLING_EMAIL_RECIPIENT_UNAVAILABLE' ORDER BY "occurredAt" DESC LIMIT 1`, [noRecipientFixture.orgId]);
  assert.ok(diagnostic.rows[0]?.details);
  const diagnosticText = JSON.stringify(diagnostic.rows[0]!.details);
  assert.match(diagnosticText, /INVALID_RECIPIENT/);
  assert.doesNotMatch(diagnosticText, /malformed billing address|inactive-|foreign-/i);
  assert.equal((await pool.query<{ status: string }>(`SELECT status FROM organization_subscriptions WHERE id=$1`, [noRecipientFixture.subscriptionId])).rows[0]?.status, "PAST_DUE");
});

test("reconciliation resolves known provider state and quarantines ambiguous creates without an object id", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const orgId = await createOrganization();
  const planId = (await pool.query<{ id: string }>(`SELECT "planId" AS id FROM organizations WHERE id=$1`, [orgId])).rows[0]!.id;
  const now = new Date();
  const customerId = randomUUID();
  const priceId = randomUUID();
  const subscriptionId = randomUUID();
  const providerSubscriptionId = `sub_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [customerId, orgId, now]);
  await pool.query(`INSERT INTO plan_prices (id,"planId",interval,"updatedAt") VALUES ($1,$2,'MONTH',$3)`, [priceId, planId, now]);
  await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","razorpaySubscriptionId","updatedAt") VALUES ($1,$2,$3,$4,'reconcile-test',$5,$6)`, [subscriptionId, orgId, customerId, priceId, providerSubscriptionId, now]);
  const store = new PostgresBillingProviderOperationStore(pool);
  const known = await store.reserve({ organizationId: orgId, product: "BIDMI_CORE", operationType: "SUBSCRIPTION_CANCEL", idempotencyKey: "known-cancel", providerMode: "RAZORPAY_TEST", targetProviderObjectId: providerSubscriptionId, requestFingerprint: "f".repeat(64) });
  await store.markSubmitted(known.operation.id);
  await store.markAmbiguous(known.operation.id, "NETWORK_OR_TIMEOUT");
  const unknown = await store.reserve({ organizationId: orgId, product: "BIDMI_CORE", operationType: "SUBSCRIPTION_CREATE", idempotencyKey: "unknown-create", providerMode: "RAZORPAY_TEST", requestFingerprint: "1".repeat(64) });
  await store.markSubmitted(unknown.operation.id);
  await store.markAmbiguous(unknown.operation.id, "NETWORK_OR_TIMEOUT");
  // Historical add-on operation fixture: insert directly to verify the shared
  // reconciliation reader can still handle preserved legacy ledger rows.
  const legacyOperationId = randomUUID();
  await pool.query(`
    INSERT INTO billing_provider_operations
      (id,"organizationId",product,"operationType","idempotencyKey","providerMode","providerObjectId","requestFingerprint",state,"attemptCount","reconciliationStatus","createdAt","updatedAt")
    VALUES ($1,$2,'IRAVYA_PROCUREMENT','SUBSCRIPTION_CREATE','legacy-addon-create','RAZORPAY_TEST',$3,$4,'AMBIGUOUS',1,'PENDING',now(),now())
  `, [legacyOperationId, orgId, `sub_legacy_${randomUUID().replaceAll("-", "")}`, "2".repeat(64)]);

  let providerReads = 0;
  const provider = {
    fetchSubscription: async (id: string) => { providerReads += 1; return { subscriptionId: id, status: "cancelled", planId: (await pool!.query<{ razorpayPlanId: string }>(`SELECT pp."razorpayPlanId" FROM organization_subscriptions s JOIN plan_prices pp ON pp.id=s."planPriceId" WHERE s.id=$1`, [subscriptionId])).rows[0]?.razorpayPlanId, paidCount: 2, totalCount: 12, chargeAt: new Date(Date.now()+86_400_000) }; },
    fetchPayment: async (id: string) => ({ id, status: "created", amount: 1, currency: "INR" }),
    findCustomer: async (id: string) => ({ id }),
  };
  const result = await new BillingReconciliationService(pool, provider, "RAZORPAY_TEST").runOnce(20);
  assert.ok(result.scannedCount >= 3);
  assert.ok(result.mismatchCount >= 2);
  assert.equal(providerReads, 1);
  const operations = await pool.query<{ idempotencyKey: string; product: string; state: string; reconciliationStatus: string }>(`SELECT "idempotencyKey",product,state,"reconciliationStatus" FROM billing_provider_operations WHERE id IN ($1,$2,$3) ORDER BY "idempotencyKey"`, [known.operation.id, unknown.operation.id, legacyOperationId]);
  assert.deepEqual(operations.rows, [
    { idempotencyKey: "known-cancel", product: "BIDMI_CORE", state: "SUCCEEDED", reconciliationStatus: "RECONCILED" },
    { idempotencyKey: "legacy-addon-create", product: "IRAVYA_PROCUREMENT", state: "RECONCILIATION_REQUIRED", reconciliationStatus: "OPERATOR_REQUIRED" },
    { idempotencyKey: "unknown-create", product: "BIDMI_CORE", state: "RECONCILIATION_REQUIRED", reconciliationStatus: "OPERATOR_REQUIRED" },
  ]);
  const state = await pool.query<{ status: string }>(`SELECT status FROM organization_subscriptions WHERE id=$1`, [subscriptionId]);
  assert.equal(state.rows[0]?.status, "CANCELED");
  const reconciledSnapshot = await pool.query<{ providerPaidCount: number; providerTotalCount: number; providerSnapshotSubscriptionId: string }>(
    `SELECT "providerPaidCount","providerTotalCount","providerSnapshotSubscriptionId" FROM organization_subscriptions WHERE id=$1`, [subscriptionId]);
  assert.equal(reconciledSnapshot.rows[0]?.providerPaidCount, 2);
  assert.equal(reconciledSnapshot.rows[0]?.providerTotalCount, 12);
  assert.equal(reconciledSnapshot.rows[0]?.providerSnapshotSubscriptionId, providerSubscriptionId);
  const run = await pool.query<{ status: string; scannedCount: number; mismatchCount: number }>(`SELECT status,"scannedCount","mismatchCount" FROM reconciliation_runs WHERE id=$1`, [result.runId]);
  assert.equal(run.rows[0]?.status, "PARTIAL");
  assert.equal(run.rows[0]?.scannedCount, result.scannedCount);
  assert.equal(run.rows[0]?.mismatchCount, result.mismatchCount);
  await pool.query(`UPDATE billing_provider_operations SET state='FAILED',"reconciliationStatus"='NOT_REQUIRED' WHERE id=$1`, [unknown.operation.id]);
  await pool.query(`UPDATE billing_provider_operations SET state='FAILED',"reconciliationStatus"='NOT_REQUIRED' WHERE id=$1`, [legacyOperationId]);
});

test("explicit handler quarantine error is stable and sanitized", () => {
  const error = new BillingWebhookQuarantineError("PROVIDER_STATE_UNMAPPED");
  assert.equal(error.diagnosticsCode, "PROVIDER_STATE_UNMAPPED");
});

test("all supported lifecycle webhook events pass the actual HTTP route, durable inbox and synchronizer worker", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const secret = `durable-route-${randomUUID()}`;
  const snapshots = new Map<string, { subscriptionId: string; status: string; planId: string; currentPeriodStart: Date; currentPeriodEnd: Date; paidCount: number; totalCount: number; chargeAt: Date; startAt: Date }>();
  const payments = new Map<string, { id: string; status: string; amount: number; currency: string; subscription_id: string; createdAt: Date }>();
  const provider = {
    createSubscription: async () => ({ subscriptionId: "sub_route_fixture", status: "created" }),
    cancelSubscription: async () => ({ subscriptionId: "sub_route_fixture", status: "cancelled" }),
    fetchSubscription: async (subscriptionId: string) => {
      const snapshot = snapshots.get(subscriptionId);
      if (!snapshot) throw new Error("unexpected synthetic provider subscription lookup");
      return snapshot;
    },
    fetchPayment: async (paymentId: string) => {
      const payment = payments.get(paymentId);
      if (!payment) throw new Error("unexpected synthetic provider payment lookup");
      return payment;
    },
  };
  const runtime = readRazorpayWebhookRuntime({
    BILLING_RAZORPAY_WEBHOOK_ENABLED: "true", BILLING_PROVIDER_MODE: "razorpay_test",
    BILLING_RAZORPAY_TEST_APPROVED: "true", BILLING_RAZORPAY_TEST_APPROVAL_REF: "DISPOSABLE-TEST-FIXTURE",
    RAZORPAY_WEBHOOK_SECRET: secret,
    RAZORPAY_ACCOUNT_ID: "acc_synthetictest",
  } as NodeJS.ProcessEnv, { provider });
  const inbox = new PostgresBillingWebhookProcessor(pool);
  const app = express();
  mountRazorpayWebhookRoute(app, runtime, inbox);
  const server = createServer(app);
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const scenarios: Array<{ event: string; providerStatus: string; paymentStatus?: string; expected: string }> = [
    { event: "subscription.authenticated", providerStatus: "authenticated", expected: "ACTIVE" },
    { event: "subscription.updated", providerStatus: "active", expected: "ACTIVE" },
    { event: "subscription.activated", providerStatus: "active", expected: "ACTIVE" },
    { event: "subscription.charged", providerStatus: "active", paymentStatus: "captured", expected: "ACTIVE" },
    { event: "subscription.pending", providerStatus: "pending", expected: "PAST_DUE" },
    { event: "subscription.halted", providerStatus: "halted", expected: "PAST_DUE" },
    { event: "subscription.cancelled", providerStatus: "cancelled", expected: "CANCELED" },
    { event: "subscription.completed", providerStatus: "completed", expected: "EXPIRED" },
    { event: "payment.authorized", providerStatus: "active", paymentStatus: "authorized", expected: "ACTIVE" },
    { event: "payment.captured", providerStatus: "active", paymentStatus: "captured", expected: "ACTIVE" },
    { event: "payment.failed", providerStatus: "pending", paymentStatus: "failed", expected: "PAST_DUE" },
  ];
  try {
    for (const [index, scenario] of scenarios.entries()) {
      const fixture = await createWebhookBillingFixture("PENDING_AUTHORIZATION", `billing-${index}-${randomUUID()}@example.test`, `buyer-${index}-${randomUUID()}@example.test`);
      const policy = await approvedPolicyForWebhookFixture(fixture);
      snapshots.set(fixture.providerSubscriptionId, {
        subscriptionId: fixture.providerSubscriptionId, status: scenario.providerStatus, planId: fixture.providerPlanId,
        currentPeriodStart: new Date(Date.now() - 60_000), currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        paidCount: 3, totalCount: 12, chargeAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), startAt: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000),
      });
      const paymentId = scenario.paymentStatus ? `pay_${randomUUID().replaceAll("-", "")}` : undefined;
      if (paymentId && scenario.paymentStatus) payments.set(paymentId, {
        id: paymentId, status: scenario.paymentStatus, amount: 1000, currency: "INR",
        subscription_id: fixture.providerSubscriptionId, createdAt: new Date(),
      });
      const eventId = `evt_${randomUUID().replaceAll("-", "")}`;
      const payload = {
        event: scenario.event, account_id: "acc_synthetictest", created_at: Math.floor(Date.now() / 1000) + index,
        payload: {
          subscription: { entity: { id: fixture.providerSubscriptionId, status: scenario.providerStatus } },
          ...(paymentId ? { payment: { entity: { id: paymentId, subscription_id: fixture.providerSubscriptionId } } } : {}),
        },
      };
      const rawBody = Buffer.from(JSON.stringify(payload));
      const signature = createHmac("sha256", secret).update(rawBody).digest("hex");
      const send: () => Promise<Response> = () => fetch(`http://127.0.0.1:${address.port}/api/v1/billing/webhooks/razorpay`, {
        method: "POST", headers: { "content-type": "application/json", "x-razorpay-event-id": eventId, "x-razorpay-signature": signature }, body: rawBody,
      });
      assert.equal((await send()).status, 202, `${scenario.event} should be durably accepted`);
      const synchronizer = new RazorpayBillingWebhookSynchronizer(provider, () => policy);
      assert.equal((await inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [eventId] })).processed, 1, `${scenario.event} should process`);
      const beforeReplay: QueryResult<{ status: string; paymentCount: number; invoiceCount: number; emailCount: number }> = await pool.query(`
        SELECT s.status::text AS status,
          (SELECT count(*)::int FROM payment_transactions p WHERE p."subscriptionId"=s.id) AS "paymentCount",
          (SELECT count(*)::int FROM billing_invoices i WHERE i."organizationId"=s."organizationId") AS "invoiceCount",
          (SELECT count(*)::int FROM email_outbox o WHERE o."organizationId"=s."organizationId") AS "emailCount"
        FROM organization_subscriptions s WHERE s.id=$1`, [fixture.subscriptionId]);
      assert.equal(beforeReplay.rows[0]?.status, scenario.expected, `${scenario.event} expected internal lifecycle status`);
      assert.equal(beforeReplay.rows[0]?.paymentCount, paymentId ? 1 : 0, `${scenario.event} payment evidence`);
      assert.equal(beforeReplay.rows[0]?.invoiceCount, 0, "invoice gate is disabled in this lifecycle fixture");
      const cycleSnapshot: QueryResult<{ providerPaidCount: number; providerTotalCount: number; providerChargeAt: Date; providerStartAt: Date; providerSnapshotEventAt: Date; providerSnapshotVerifiedAt: Date }> = await pool.query(
        `SELECT "providerPaidCount","providerTotalCount","providerChargeAt","providerStartAt","providerSnapshotEventAt","providerSnapshotVerifiedAt" FROM organization_subscriptions WHERE id=$1`, [fixture.subscriptionId]);
      assert.equal(cycleSnapshot.rows[0]?.providerPaidCount, 3);
      assert.equal(cycleSnapshot.rows[0]?.providerTotalCount, 12);
      assert.equal(cycleSnapshot.rows[0]?.providerChargeAt.toISOString(), snapshots.get(fixture.providerSubscriptionId)?.chargeAt.toISOString());
      assert.equal(cycleSnapshot.rows[0]?.providerStartAt.toISOString(), snapshots.get(fixture.providerSubscriptionId)?.startAt.toISOString());
      assert.ok(cycleSnapshot.rows[0]?.providerSnapshotEventAt instanceof Date);
      assert.ok(cycleSnapshot.rows[0]?.providerSnapshotVerifiedAt instanceof Date);
      const accessRows = await pool.query<any>(`SELECT o.status::text AS "organizationStatus",s.status::text AS status,
        s."razorpaySubscriptionId" AS "providerSubscriptionId",s."currentPeriodStart",s."currentPeriodEnd",s."trialEndsAt",s."createdAt",
        p.code AS "planCode",pp.interval::text AS interval,pp."amountMinor",pp.currency,pp."razorpayPlanId",pp."isApproved" AS approved,pp."effectiveFrom",pp."effectiveUntil"
        FROM organization_subscriptions s JOIN organizations o ON o.id=s."organizationId"
        JOIN plan_prices pp ON pp.id=s."planPriceId" JOIN plans p ON p.id=pp."planId" WHERE s.id=$1`, [fixture.subscriptionId]);
      const successfulPayments = await pool.query<any>(`SELECT "amountMinor",currency,"providerCreatedAt","razorpayPaymentId" AS "providerPaymentId"
        FROM payment_transactions WHERE "subscriptionId"=$1 AND status='SUCCEEDED'`, [fixture.subscriptionId]);
      const accessRow = accessRows.rows[0];
      const paidAccess = hasEffectiveBillingEntitlement({
        enforced: true, organizationStatus: accessRow.organizationStatus,
        subscription: {
          status: accessRow.status, providerSubscriptionId: accessRow.providerSubscriptionId,
          currentPeriodStart: accessRow.currentPeriodStart, currentPeriodEnd: accessRow.currentPeriodEnd,
          trialEndsAt: accessRow.trialEndsAt, createdAt: accessRow.createdAt,
          price: { planCode: accessRow.planCode, interval: accessRow.interval, amountMinor: accessRow.amountMinor,
            currency: accessRow.currency, razorpayPlanId: accessRow.razorpayPlanId, approved: accessRow.approved,
            effectiveFrom: accessRow.effectiveFrom, effectiveUntil: accessRow.effectiveUntil },
          successfulPayments: successfulPayments.rows,
        },
      }, policy);
      assert.equal(paidAccess, scenario.paymentStatus === "captured", `${scenario.event} paid access requires a verified captured payment`);
      assert.equal((await send()).status, 200, `${scenario.event} replay should be acknowledged as duplicate`);
      assert.deepEqual(await inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [eventId] }), { claimed: 0, processed: 0, quarantined: 0, retried: 0 });
      const afterReplay: QueryResult<{ status: string; paymentCount: number; invoiceCount: number; emailCount: number }> = await pool.query(`SELECT s.status::text AS status,
        (SELECT count(*)::int FROM payment_transactions p WHERE p."subscriptionId"=s.id) AS "paymentCount",
        (SELECT count(*)::int FROM billing_invoices i WHERE i."organizationId"=s."organizationId") AS "invoiceCount",
        (SELECT count(*)::int FROM email_outbox o WHERE o."organizationId"=s."organizationId") AS "emailCount"
        FROM organization_subscriptions s WHERE s.id=$1`, [fixture.subscriptionId]);
      assert.deepEqual(afterReplay.rows[0], beforeReplay.rows[0], `${scenario.event} replay must not duplicate payments, invoices or emails`);
      const inboxState: QueryResult<{ status: string; count: number }> = await pool.query(`SELECT min(status::text) AS status,count(*)::int AS count FROM billing_webhook_events WHERE "providerEventId"=$1`, [eventId]);
      assert.deepEqual(inboxState.rows[0], { status: "PROCESSED", count: 1 });
      process.stdout.write(`WEBHOOK_HTTP_LIFECYCLE ${scenario.event} ${scenario.expected} PROCESSED\n`);
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("unsupported selected Razorpay events are durably quarantined without financial or entitlement changes", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const secret = `unsupported-events-${randomUUID()}`;
  const fixture = await createWebhookBillingFixture("PENDING_AUTHORIZATION", null, null);
  const events = [
    "subscription.paused", "subscription.resumed", "refund.created", "refund.processed", "refund.failed",
    "invoice.paid", "invoice.partially_paid", "invoice.expired",
  ];
  const runtime = readRazorpayWebhookRuntime({
    BILLING_RAZORPAY_WEBHOOK_ENABLED: "true", BILLING_PROVIDER_MODE: "razorpay_test",
    BILLING_RAZORPAY_TEST_APPROVED: "true", BILLING_RAZORPAY_TEST_APPROVAL_REF: "DISPOSABLE-TEST-FIXTURE",
    RAZORPAY_WEBHOOK_SECRET: secret, RAZORPAY_ACCOUNT_ID: "acc_synthetictest",
  } as NodeJS.ProcessEnv, { provider: { fetchSubscription: async () => { throw new Error("unsupported event must not trigger provider readback"); } } as any });
  const inbox = new PostgresBillingWebhookProcessor(pool);
  const app = express();
  mountRazorpayWebhookRoute(app, runtime, inbox);
  const server = createServer(app);
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    for (const eventType of events) {
      const providerEventId = `evt_${randomUUID().replaceAll("-", "")}`;
      const payload = { event: eventType, account_id: "acc_synthetictest", created_at: Math.floor(Date.now() / 1000), payload: {} };
      const rawBody = Buffer.from(JSON.stringify(payload));
      const signature = createHmac("sha256", secret).update(rawBody).digest("hex");
      const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/billing/webhooks/razorpay`, {
        method: "POST", headers: { "content-type": "application/json", "x-razorpay-event-id": providerEventId, "x-razorpay-signature": signature }, body: rawBody,
      });
      assert.equal(response.status, 202);
      const persisted: QueryResult<{ status: string; diagnosticsCode: string }> = await pool.query(
        `SELECT status::text AS status,"diagnosticsCode" FROM billing_webhook_events WHERE "providerEventId"=$1`, [providerEventId]);
      assert.deepEqual(persisted.rows[0], { status: "QUARANTINED", diagnosticsCode: "UNSUPPORTED_EVENT" }, eventType);
    }
    const state = await pool.query<{ status: string; payments: number; invoices: number }>(`SELECT s.status::text AS status,
      (SELECT count(*)::int FROM payment_transactions p WHERE p."subscriptionId"=s.id) AS payments,
      (SELECT count(*)::int FROM billing_invoices i WHERE i."organizationId"=s."organizationId") AS invoices
      FROM organization_subscriptions s WHERE s.id=$1`, [fixture.subscriptionId]);
    assert.deepEqual(state.rows[0], { status: "PENDING_AUTHORIZATION", payments: 0, invoices: 0 });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("a delayed activation snapshot cannot overwrite a newer concurrent cancellation", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const fixture = await createWebhookBillingFixture("PENDING_AUTHORIZATION", `race-${randomUUID().slice(0, 8)}@example.invalid`, null);
  const policy = await approvedPolicyForWebhookFixture(fixture);
  const inbox = new PostgresBillingWebhookProcessor(pool);
  const olderId = `evt_${randomUUID().replaceAll("-", "")}`;
  const newerId = `evt_${randomUUID().replaceAll("-", "")}`;
  const baseTime = Math.floor(Date.now() / 1000);
  let releaseOlder!: () => void;
  let signalOlderStarted!: () => void;
  const olderStarted = new Promise<void>((resolve) => { signalOlderStarted = resolve; });
  const olderGate = new Promise<void>((resolve) => { releaseOlder = resolve; });
  let providerCalls = 0;
  const provider = {
    fetchSubscription: async (id: string) => {
      providerCalls += 1;
      if (providerCalls === 1) {
        signalOlderStarted();
        await olderGate;
        return { subscriptionId: id, status: "active", planId: fixture.providerPlanId, paidCount: 1, totalCount: 12 };
      }
      return { subscriptionId: id, status: "cancelled", planId: fixture.providerPlanId, paidCount: 2, totalCount: 12 };
    },
    fetchPayment: async () => { throw new Error("unexpected payment lookup"); },
  };
  const synchronizer = new RazorpayBillingWebhookSynchronizer(provider, () => policy);
  const older = subscriptionEvent("subscription.activated", fixture.providerSubscriptionId, baseTime, "active");
  const newer = subscriptionEvent("subscription.cancelled", fixture.providerSubscriptionId, baseTime + 10, "cancelled");
  await inbox.enqueueVerifiedEvent({ providerEventId: olderId, eventType: older.event, rawBodySha256: "1".repeat(64), payload: older });
  await inbox.enqueueVerifiedEvent({ providerEventId: newerId, eventType: newer.event, rawBodySha256: "2".repeat(64), payload: newer });
  const olderRun = inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [olderId] });
  await olderStarted;
  const newerRun = await inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [newerId] });
  releaseOlder();
  const olderResult = await olderRun;
  assert.equal(newerRun.processed, 1);
  assert.equal(olderResult.processed, 1, "older event is consumed but fenced from changing lifecycle state");
  const cycleState = await pool.query<{ providerPaidCount: number; providerSnapshotEventAt: Date }>(`SELECT "providerPaidCount","providerSnapshotEventAt" FROM organization_subscriptions WHERE id=$1`, [fixture.subscriptionId]);
  assert.equal(cycleState.rows[0]?.providerPaidCount, 2, "the older provider readback cannot overwrite a newer verified cycle count");
  assert.equal(cycleState.rows[0]?.providerSnapshotEventAt.getTime(), (baseTime + 10) * 1000);
  const state = await pool.query<{ status: string; providerStatus: string; providerStatusEventAt: Date }>(
    `SELECT status::text AS status,"providerStatus","providerStatusEventAt" FROM organization_subscriptions WHERE id=$1`, [fixture.subscriptionId]);
  assert.equal(state.rows[0]?.status, "CANCELED");
  assert.equal(state.rows[0]?.providerStatus, "cancelled");
  assert.equal(state.rows[0]?.providerStatusEventAt.getTime(), (baseTime + 10) * 1000);
  assert.equal((await pool.query(`SELECT id FROM email_outbox WHERE "organizationId"=$1 AND template='SUBSCRIPTION_ACTIVATED'`, [fixture.orgId])).rowCount, 0);
});

test("equal-timestamp concurrent cancellation wins over activation and fences the stale worker", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const fixture = await createWebhookBillingFixture("PENDING_AUTHORIZATION", `equal-time-${randomUUID().slice(0, 8)}@example.invalid`, null);
  const policy = await approvedPolicyForWebhookFixture(fixture);
  const inbox = new PostgresBillingWebhookProcessor(pool);
  const eventAt = Math.floor(Date.now() / 1000);
  const activationId = `evt_${randomUUID().replaceAll("-", "")}`;
  const cancellationId = `evt_${randomUUID().replaceAll("-", "")}`;
  let unblockActivation!: () => void;
  let activationFetched!: () => void;
  const activationGate = new Promise<void>((resolve) => { unblockActivation = resolve; });
  const activationStarted = new Promise<void>((resolve) => { activationFetched = resolve; });
  let calls = 0;
  const provider = {
    fetchSubscription: async (id: string) => {
      calls += 1;
      if (calls === 1) { activationFetched(); await activationGate; return { subscriptionId: id, status: "active", planId: fixture.providerPlanId }; }
      return { subscriptionId: id, status: "cancelled", planId: fixture.providerPlanId };
    },
    fetchPayment: async () => { throw new Error("unexpected payment lookup"); },
  };
  const synchronizer = new RazorpayBillingWebhookSynchronizer(provider, () => policy);
  const activation = subscriptionEvent("subscription.activated", fixture.providerSubscriptionId, eventAt, "active");
  const cancellation = subscriptionEvent("subscription.cancelled", fixture.providerSubscriptionId, eventAt, "cancelled");
  await inbox.enqueueVerifiedEvent({ providerEventId: activationId, eventType: activation.event, rawBodySha256: "a".repeat(64), payload: activation });
  await inbox.enqueueVerifiedEvent({ providerEventId: cancellationId, eventType: cancellation.event, rawBodySha256: "b".repeat(64), payload: cancellation });
  const activationRun = inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [activationId] });
  await activationStarted;
  const cancellationRun = await inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [cancellationId] });
  unblockActivation();
  const delayedActivationRun = await activationRun;
  assert.equal(cancellationRun.processed, 1);
  const delayedEvent = await pool.query(`SELECT status::text AS status,"diagnosticsCode" FROM billing_webhook_events WHERE "providerEventId"=$1`, [activationId]);
  assert.equal(delayedActivationRun.processed, 1, `delayed event should commit as processed: ${JSON.stringify({ run: delayedActivationRun, event: delayedEvent.rows[0] })}`);
  const state = await pool.query<{ status: string; providerStatus: string; providerStatusEventAt: Date }>(`SELECT status::text AS status,"providerStatus","providerStatusEventAt" FROM organization_subscriptions WHERE id=$1`, [fixture.subscriptionId]);
  assert.equal(state.rows[0]?.status, "CANCELED");
  assert.equal(state.rows[0]?.providerStatus, "cancelled");
  assert.equal(state.rows[0]?.providerStatusEventAt.getTime(), eventAt * 1000);
  assert.equal((await pool.query(`SELECT id FROM email_outbox WHERE "organizationId"=$1 AND template='SUBSCRIPTION_ACTIVATED'`, [fixture.orgId])).rowCount, 0);
});

test("provider plan and captured amount mismatches are quarantined without payment or entitlement writes", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const fixture = await createWebhookBillingFixture("PENDING_AUTHORIZATION", `mismatch-${randomUUID().slice(0, 8)}@example.invalid`, null);
  const policy = await approvedPolicyForWebhookFixture(fixture);
  const inbox = new PostgresBillingWebhookProcessor(pool);
  let providerPlanId = "plan_wrong_application";
  let paymentAmount = 1000;
  const provider = {
    fetchSubscription: async (id: string) => ({ subscriptionId: id, status: "created", planId: providerPlanId }),
    fetchPayment: async (id: string) => ({ id, status: "captured", amount: paymentAmount, currency: "INR", subscription_id: fixture.providerSubscriptionId, createdAt: new Date() }),
  };
  const synchronizer = new RazorpayBillingWebhookSynchronizer(provider, () => policy);
  const eventAt = Math.floor(Date.now() / 1000);
  const enqueue = async (eventId: string, paymentId: string) => {
    const payload = subscriptionEvent("payment.captured", fixture.providerSubscriptionId, eventAt, "created", paymentId);
    await inbox.enqueueVerifiedEvent({ providerEventId: eventId, eventType: payload.event, rawBodySha256: "c".repeat(64), payload });
    return inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [eventId] });
  };
  assert.equal((await enqueue(`evt_${randomUUID().replaceAll("-", "")}`, `pay_${randomUUID().replaceAll("-", "")}`)).quarantined, 1);
  providerPlanId = fixture.providerPlanId;
  paymentAmount = 999;
  assert.equal((await enqueue(`evt_${randomUUID().replaceAll("-", "")}`, `pay_${randomUUID().replaceAll("-", "")}`)).quarantined, 1);
  assert.equal((await pool.query(`SELECT id FROM payment_transactions WHERE "organizationId"=$1`, [fixture.orgId])).rowCount, 0);
  assert.equal((await pool.query(`SELECT status::text AS status FROM organization_subscriptions WHERE id=$1`, [fixture.subscriptionId])).rows[0]?.status, "PENDING_AUTHORIZATION");
});

test("paid activation waits for verified payment and duplicate captured/charged events deduplicate", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const fixture = await createWebhookBillingFixture("PENDING_AUTHORIZATION", `activation-${randomUUID().slice(0, 8)}@example.invalid`, null);
  const policy = await approvedPolicyForWebhookFixture(fixture);
  const inbox = new PostgresBillingWebhookProcessor(pool);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const periodStart = new Date(nowSeconds * 1000 - 60_000);
  const periodEnd = new Date(nowSeconds * 1000 + 30 * 86_400_000);
  const paymentId = `pay_${randomUUID().replaceAll("-", "")}`;
  const provider = {
    fetchSubscription: async (id: string) => ({ subscriptionId: id, status: "active", planId: fixture.providerPlanId, currentPeriodStart: periodStart, currentPeriodEnd: periodEnd }),
    fetchPayment: async (id: string) => ({ id, status: "captured", amount: 1000, currency: "INR", subscription_id: fixture.providerSubscriptionId, createdAt: new Date() }),
  };
  const synchronizer = new RazorpayBillingWebhookSynchronizer(provider, () => policy);
  const activationId = `evt_${randomUUID().replaceAll("-", "")}`;
  const activation = subscriptionEvent("subscription.activated", fixture.providerSubscriptionId, nowSeconds, "active");
  await inbox.enqueueVerifiedEvent({ providerEventId: activationId, eventType: activation.event, rawBodySha256: "3".repeat(64), payload: activation });
  assert.equal((await inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [activationId] })).processed, 1);
  assert.equal((await pool.query(`SELECT id FROM email_outbox WHERE "organizationId"=$1 AND template='SUBSCRIPTION_ACTIVATED'`, [fixture.orgId])).rowCount, 0,
    "provider authentication alone must not send a paid-activation email");

  const captured = subscriptionEvent("payment.captured", fixture.providerSubscriptionId, nowSeconds + 1, "active", paymentId);
  const capturedId = `evt_${randomUUID().replaceAll("-", "")}`;
  const charged = subscriptionEvent("subscription.charged", fixture.providerSubscriptionId, nowSeconds + 2, "active", paymentId);
  const chargedId = `evt_${randomUUID().replaceAll("-", "")}`;
  const duplicateCharge = subscriptionEvent("subscription.charged", fixture.providerSubscriptionId, nowSeconds + 3, "active", paymentId);
  const duplicateId = `evt_${randomUUID().replaceAll("-", "")}`;
  await inbox.enqueueVerifiedEvent({ providerEventId: capturedId, eventType: captured.event, rawBodySha256: "4".repeat(64), payload: captured });
  await inbox.enqueueVerifiedEvent({ providerEventId: chargedId, eventType: charged.event, rawBodySha256: "5".repeat(64), payload: charged });
  await inbox.enqueueVerifiedEvent({ providerEventId: duplicateId, eventType: duplicateCharge.event, rawBodySha256: "6".repeat(64), payload: duplicateCharge });
  const concurrentResults = await Promise.all([capturedId, chargedId, duplicateId].map((providerEventId) =>
    inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [providerEventId] })));
  assert.ok(concurrentResults.every((result) => result.processed === 1), "independent workers can safely process the same subscription concurrently");

  const [payments, activationEmails, renewalEmails] = await Promise.all([
    pool.query(`SELECT id,status::text AS status FROM payment_transactions WHERE "organizationId"=$1 AND "razorpayPaymentId"=$2`, [fixture.orgId, paymentId]),
    pool.query(`SELECT "idempotencyKey" FROM email_outbox WHERE "organizationId"=$1 AND template='SUBSCRIPTION_ACTIVATED'`, [fixture.orgId]),
    pool.query(`SELECT "idempotencyKey" FROM email_outbox WHERE "organizationId"=$1 AND template='RENEWAL_SUCCEEDED'`, [fixture.orgId]),
  ]);
  assert.equal(payments.rowCount, 1);
  assert.equal(payments.rows[0]?.status, "SUCCEEDED");
  assert.equal(activationEmails.rowCount, 1);
  assert.equal(activationEmails.rows[0]?.idempotencyKey, `billing-paid-activation:${fixture.subscriptionId}`);
  assert.equal(renewalEmails.rowCount, 1, "all events for one successful payment/period queue one renewal email");
});

test("a delayed failed payment cannot downgrade a newer verified renewal", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const fixture = await createWebhookBillingFixture("PAST_DUE", `ordering-${randomUUID().slice(0, 8)}@example.invalid`, null);
  const policy = await approvedPolicyForWebhookFixture(fixture);
  const inbox = new PostgresBillingWebhookProcessor(pool);
  const baseTime = Math.floor(Date.now() / 1000) - 60;
  const periodStart = new Date(baseTime * 1000 - 60_000);
  const periodEnd = new Date(baseTime * 1000 + 30 * 86_400_000);
  const renewalPaymentId = `pay_${randomUUID().replaceAll("-", "")}`;
  const failedPaymentId = `pay_${randomUUID().replaceAll("-", "")}`;
  const provider = {
    fetchSubscription: async (id: string) => ({ subscriptionId: id, status: "active", planId: fixture.providerPlanId, currentPeriodStart: periodStart, currentPeriodEnd: periodEnd }),
    fetchPayment: async (id: string) => ({ id, status: id === failedPaymentId ? "failed" : "captured", amount: 1000, currency: "INR", subscription_id: fixture.providerSubscriptionId, createdAt: new Date((baseTime + (id === failedPaymentId ? 10 : 20)) * 1000) }),
  };
  const synchronizer = new RazorpayBillingWebhookSynchronizer(provider, () => policy, true);
  const renewal = subscriptionEvent("subscription.charged", fixture.providerSubscriptionId, baseTime + 20, "active", renewalPaymentId);
  const renewalId = `evt_${randomUUID().replaceAll("-", "")}`;
  await inbox.enqueueVerifiedEvent({ providerEventId: renewalId, eventType: renewal.event, rawBodySha256: "7".repeat(64), payload: renewal });
  assert.equal((await inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [renewalId] })).processed, 1);
  const delayedFailure = subscriptionEvent("payment.failed", fixture.providerSubscriptionId, baseTime + 10, "active", failedPaymentId);
  const failureId = `evt_${randomUUID().replaceAll("-", "")}`;
  await inbox.enqueueVerifiedEvent({ providerEventId: failureId, eventType: delayedFailure.event, rawBodySha256: "8".repeat(64), payload: delayedFailure });
  assert.equal((await inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [failureId] })).processed, 1);
  const state = await pool.query<{ status: string; providerStatusEventAt: Date }>(`SELECT status::text AS status,"providerStatusEventAt" FROM organization_subscriptions WHERE id=$1`, [fixture.subscriptionId]);
  assert.equal(state.rows[0]?.status, "ACTIVE");
  assert.equal(state.rows[0]?.providerStatusEventAt.getTime(), (baseTime + 20) * 1000);
  assert.equal((await pool.query(`SELECT id FROM email_outbox WHERE "organizationId"=$1 AND template='PAYMENT_FAILED'`, [fixture.orgId])).rowCount, 0);
});

test("pending, halted and initial payment failure safely move to non-entitled past due", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const inbox = new PostgresBillingWebhookProcessor(pool);
  const cases = [
    { event: "subscription.pending", providerStatus: "pending" },
    { event: "subscription.halted", providerStatus: "halted" },
    { event: "payment.failed", providerStatus: "pending" },
  ];
  for (const [index, scenario] of cases.entries()) {
    const fixture = await createWebhookBillingFixture("PENDING_AUTHORIZATION", null, null);
    const policy = await approvedPolicyForWebhookFixture(fixture);
    const failedPaymentId = `pay_${randomUUID().replaceAll("-", "")}`;
    const provider = {
      fetchSubscription: async (id: string) => ({ subscriptionId: id, status: scenario.providerStatus, planId: fixture.providerPlanId }),
      fetchPayment: async (id: string) => ({ id, status: "failed", amount: 1000, currency: "INR", subscription_id: fixture.providerSubscriptionId, createdAt: new Date() }),
    };
    const synchronizer = new RazorpayBillingWebhookSynchronizer(provider, () => policy);
    const payload = subscriptionEvent(scenario.event, fixture.providerSubscriptionId, Math.floor(Date.now() / 1000) + index,
      scenario.providerStatus, scenario.event === "payment.failed" ? failedPaymentId : undefined);
    const eventId = `evt_${randomUUID().replaceAll("-", "")}`;
    await inbox.enqueueVerifiedEvent({ providerEventId: eventId, eventType: payload.event, rawBodySha256: "9".repeat(64), payload });
    assert.equal((await inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [eventId] })).processed, 1);
    const lifecycleRows: { rows: { status: string }[] } = await pool.query(`SELECT status::text AS status FROM organization_subscriptions WHERE id=$1`, [fixture.subscriptionId]);
    assert.equal(lifecycleRows.rows[0]?.status, "PAST_DUE");
    assert.equal((await pool.query(`SELECT id FROM email_outbox WHERE "organizationId"=$1 AND template='SUBSCRIPTION_ACTIVATED'`, [fixture.orgId])).rowCount, 0);
  }
});

test("a failed provider fetch retries and recovers the durable event", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const fixture = await createWebhookBillingFixture("PENDING_AUTHORIZATION", null, null);
  const policy = await approvedPolicyForWebhookFixture(fixture);
  const payload = subscriptionEvent("subscription.pending", fixture.providerSubscriptionId, Math.floor(Date.now() / 1000), "pending");
  const eventId = `evt_${randomUUID().replaceAll("-", "")}`;
  const inbox = new PostgresBillingWebhookProcessor(pool);
  await inbox.enqueueVerifiedEvent({ providerEventId: eventId, eventType: payload.event, rawBodySha256: "a".repeat(64), payload });
  let calls = 0;
  const provider = {
    fetchSubscription: async (id: string) => {
      calls += 1;
      if (calls === 1) throw new Error("synthetic temporary provider outage");
      return { subscriptionId: id, status: "pending", planId: fixture.providerPlanId };
    },
    fetchPayment: async () => { throw new Error("unexpected payment lookup"); },
  };
  const synchronizer = new RazorpayBillingWebhookSynchronizer(provider, () => policy);
  assert.equal((await inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [eventId], maxAttempts: 3 })).retried, 1);
  await pool.query(`UPDATE billing_webhook_events SET "nextAttemptAt"=now()-interval '1 second' WHERE "providerEventId"=$1`, [eventId]);
  assert.equal((await inbox.processBatch(synchronizer, { limit: 1, providerEventIds: [eventId], maxAttempts: 3 })).processed, 1);
  const [subscription, inboxRow] = await Promise.all([
    pool.query<{ status: string }>(`SELECT status::text AS status FROM organization_subscriptions WHERE id=$1`, [fixture.subscriptionId]),
    pool.query<{ status: string; attemptCount: number }>(`SELECT status::text AS status,"attemptCount" FROM billing_webhook_events WHERE "providerEventId"=$1`, [eventId]),
  ]);
  assert.equal(subscription.rows[0]?.status, "PAST_DUE");
  assert.deepEqual(inboxRow.rows[0], { status: "PROCESSED", attemptCount: 2 });
});
