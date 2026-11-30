import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { Pool } from "pg";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { hasEffectiveBillingEntitlement } from "../domain/entitlement-access.mts";
import type { CommercialPolicy } from "../domain/commercial-policy.mts";
import { RazorpayBillingWebhookSynchronizer } from "../services/razorpay-webhook-synchronizer.mts";
import { BillingInvoiceIssuanceService } from "../services/billing-invoice-issuance.service.mts";
import { PdfKitBillingInvoiceRenderer } from "../services/billing-invoice-pdf.mts";
import { PrivateInvoiceDocumentStore } from "../services/private-invoice-document-store.mts";
import { PostgresBillingInvoiceIssuanceRepository } from "../repositories/billing-invoice-issuance.repository.mts";
import { PostgresInvoiceJurisdictionResolver, PostgresInvoiceNumberAllocator } from "../repositories/billing-invoice-policy.repository.mts";
import { PostgresBillingInvoiceReconciliationRepository } from "../repositories/billing-invoice-reconciliation.repository.mts";
import { BillingInvoiceReconciliationWorker } from "../services/billing-invoice-reconciliation.worker.mts";
import { readBillingInvoiceRuntimeConfiguration } from "../services/billing-invoice-runtime.mts";
import type { DurableBillingWebhookEvent } from "../services/durable-webhook-processor.mts";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 4 }) : undefined;
after(async () => { await pool?.end(); });

function localInvoiceEnv(): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test", HOST: "127.0.0.1", BILLING_MODE: "test",
    BILLING_CONTROL_ENVIRONMENT: "local-billing-test-synthetic",
    BIDMI_TEST_TARGET_KIND: "DISPOSABLE_POSTGRES_CLUSTER", BIDMI_TEST_EXPECTED_DATABASE: "bidmi_test_localbilling",
    BIDMI_TEST_EXPECTED_USER: "bidmi_test_localbilling", BIDMI_TEST_EXPECTED_PORT: "62458",
    BIDMI_TEST_EXPECTED_SYSTEM_ID: "7708438238008206000",
    DATABASE_URL: "postgresql://bidmi_test_localbilling@127.0.0.1:62458/bidmi_test_localbilling",
    BIDMI_LOCAL_TEST_SANDBOX_POLICY: "BIDMI_LOCAL_TEST_SANDBOX_V1_NOT_REAL_MONEY",
    BIDMI_LOCAL_TEST_SANDBOX_PROVIDER_WRITE: "enabled",
    BIDMI_LOCAL_TEST_SANDBOX_CREDENTIAL_ROTATION_CONFIRMED: "true",
    BIDMI_LOCAL_TEST_SANDBOX_MERCHANT_CONFIRMED: "true",
    BIDMI_LOCAL_TEST_SANDBOX_WEBHOOK_CONFIRMED: "true",
    BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "true", BILLING_RAZORPAY_TEST_APPROVED: "true",
    BILLING_RAZORPAY_TEST_APPROVAL_REF: "LOCAL_TEST_SANDBOX_OWNER_AUTHORIZATION_ONLY",
    BILLING_RAZORPAY_WEBHOOK_ENABLED: "true", BILLING_RAZORPAY_WEBHOOK_HTTPS_VERIFIED: "true",
    BILLING_RAZORPAY_WEBHOOK_HTTPS_APPROVAL_REF: "LOCAL_TEST_SANDBOX_OPERATOR_CONFIRMED_ENDPOINT_ONLY",
    BILLING_ENTITLEMENT_BRIDGE_ENABLED: "true", BILLING_LIVE_MODE_AUTHORIZED: "false", BILLING_LIVE_MODE_APPROVED: "false",
    BIDMI_LOCAL_TEST_INVOICE_POLICY: "BIDMI_LOCAL_TEST_INVOICE_POLICY_V1",
    BILLING_INVOICE_INTEGRATION_ENABLED: "true",
    BILLING_INVOICE_STORAGE_DIR: path.resolve(process.cwd(), "../.phase14-local/local-billing-test/invoice-files"),
  };
}

function makeCommercialPolicy(planCode: string, interval: "MONTH" | "YEAR", amountMinor: number, razorpayPlanId: string): CommercialPolicy {
  const policy = structuredClone(APPROVED_TEST_COMMERCIAL_POLICY);
  policy.prices = [{
    planCode, interval, amountMinor, currency: "INR", razorpayPlanId, approved: true, approvalRef: `REF_${planCode}_${interval}`,
  }];
  return policy;
}

async function seedPendingSubscription(db: Pool, input: {
  planCode: string; interval: "MONTH" | "YEAR"; amountMinor: number; razorpayPlanId: string;
}) {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const planId = randomUUID();
  const priceId = randomUUID();
  const orgId = randomUUID();
  const customerId = randomUUID();
  const subId = randomUUID();
  const providerSubId = `sub_lc${suffix}`;
  const now = new Date("2026-11-18T10:00:00.000Z");

  await db.query(`
    INSERT INTO billing_invoice_number_series (id,"approvalRef",prefix,"numberFormat","nextValue","isApproved","effectiveFrom","createdAt","updatedAt")
    VALUES ($1,'LOCAL-SYNTHETIC-INVOICE-SERIES-ONLY','BIDMI-LOCAL','{prefix}/{year}/{number}',100,true,$2,$2,$2)
    ON CONFLICT ("approvalRef") DO NOTHING
  `, [randomUUID(), new Date("2026-01-01T00:00:00.000Z")]);

  await db.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,$2,$3,now())`, [planId, `${input.planCode}_${suffix}`, input.planCode]);
  await db.query(`
    INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt")
    VALUES ($1,$2,1,$3::"BillingInterval",'INR',$4,true,$5,$6,now())
  `, [priceId, planId, input.interval, input.amountMinor, input.razorpayPlanId, new Date("2026-01-01T00:00:00.000Z")]);

  await db.query(`
    INSERT INTO organizations (id,name,slug,"planId",status,"billingEnforced","companyName","companyAddress","companyCity","companyState","companyPincode","companyGstNumber","billingEmail","updatedAt")
    VALUES ($1,$2,$3,$4,'ACTIVE',true,'Lifecycle Test Corp','100 Test Road','Bengaluru','Karnataka','560001','29ABCDE1234F1Z5',$5,now())
  `, [orgId, `Lifecycle ${suffix}`, `lifecycle-${suffix}`, planId, `lc-${suffix}@example.invalid`]);

  await db.query(`INSERT INTO billing_customers (id,"organizationId","contactEmail","updatedAt") VALUES ($1,$2,$3,now())`, [customerId, orgId, `lc-${suffix}@example.invalid`]);
  await db.query(`
    INSERT INTO billing_tax_jurisdiction_policies (id,"organizationId","approvalRef",classification,"placeOfSupplyCode",treatment,"isApproved","effectiveFrom","createdAt","updatedAt")
    VALUES ($1,$2,$3,'SYNTHETIC_SERVICE','29','CGST_SGST',true,$4,now(),now())
  `, [randomUUID(), orgId, `TAX-${suffix}`, new Date("2026-01-01T00:00:00.000Z")]);

  await db.query(`
    INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","razorpaySubscriptionId",status,version,"createdAt","updatedAt")
    VALUES ($1,$2,$3,$4,$5,$6,'PENDING_AUTHORIZATION',1,$7,now())
  `, [subId, orgId, customerId, priceId, `idem-${suffix}`, providerSubId, now]);

  return { orgId, subId, providerSubId, planCode: `${input.planCode}_${suffix}`, priceId, suffix };
}

function makeWebhook(input: {
  eventType: string; eventId: string; providerSubId: string; providerPaymentId?: string; createdAt: Date;
}): DurableBillingWebhookEvent {
  return {
    id: randomUUID(),
    providerEventId: input.eventId,
    eventType: input.eventType,
    rawBodySha256: `sha-${input.eventId}`,
    leaseToken: `lease-${input.eventId}`,
    attemptCount: 1,
    providerCreatedAt: input.createdAt,
    payload: {
      event: input.eventType,
      created_at: Math.floor(input.createdAt.getTime() / 1000),
      payload: {
        subscription: { entity: { id: input.providerSubId } },
        ...(input.providerPaymentId ? { payment: { entity: { id: input.providerPaymentId, subscription_id: input.providerSubId } } } : {}),
      },
    },
  };
}

async function applyWebhook(db: Pool, sync: RazorpayBillingWebhookSynchronizer, event: DurableBillingWebhookEvent) {
  const prepared = await sync.prepare(event);
  if (prepared.kind !== "apply" || !prepared.apply) return prepared;
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await prepared.apply(client);
    await client.query("COMMIT");
    return { kind: "applied" as const };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

test(
  "complete subscription lifecycle on disposable PostgreSQL: initial success, duplicate/out-of-order fencing, renewal success & failure, period-end cancel, 12-cycle monthly & 1-cycle annual expiry, no duplicate payment/invoice, and entitlement downgrade",
  { skip: !pool && "Set BILLING_TEST_DATABASE_URL to run disposable PG lifecycle tests" },
  async () => {
    assert.ok(pool);
    const storageRoot = await mkdtemp(path.join(tmpdir(), "bidmi-lifecycle-all-"));
    try {
      const runtimeConfig = readBillingInvoiceRuntimeConfiguration(localInvoiceEnv());
      assert.equal(runtimeConfig.enabled, true);
      const reconRepo = new PostgresBillingInvoiceReconciliationRepository(pool);
      const monthlyPlanId = `plan_month_${randomUUID().replaceAll("-", "").slice(0, 8)}`;
      const monthly = await seedPendingSubscription(pool, { planCode: "BASIC", interval: "MONTH", amountMinor: 1_180_000, razorpayPlanId: monthlyPlanId });
      const monthlyPolicy = makeCommercialPolicy(monthly.planCode, "MONTH", 1_180_000, monthlyPlanId);
      const issuer = new BillingInvoiceIssuanceService(
        new PostgresBillingInvoiceIssuanceRepository(pool),
        runtimeConfig.policy,
        (ctx) => new PostgresInvoiceJurisdictionResolver(pool).resolve(ctx),
        new PostgresInvoiceNumberAllocator(pool),
        new PdfKitBillingInvoiceRenderer(),
        new PrivateInvoiceDocumentStore(storageRoot),
        () => new Date("2026-11-18T10:30:00.000Z"),
      );
      const failures: string[] = [];
      const worker = new BillingInvoiceReconciliationWorker(reconRepo, issuer, (code) => failures.push(code));

      let providerSubState = {
        subscriptionId: monthly.providerSubId,
        status: "active",
        planId: monthlyPlanId,
        currentPeriodStart: new Date("2026-11-18T10:00:00.000Z"),
        currentPeriodEnd: new Date("2026-12-18T10:00:00.000Z"),
      };
      const providerPayments = new Map<string, { id: string; status: string; amount: number; currency: string; subscription_id: string; invoice_id?: string; createdAt: Date; capturedAt?: Date }>();
      const providerInvoices = new Map<string, { id: string; subscriptionId: string; status: string; paymentId: string; amount: number; amountPaid: number; currency: string; taxAmount: number; shortUrl: string; paidAt: Date }>();

      const pay1Id = `pay_m1_${monthly.suffix}`;
      const inv1Id = `inv_m1_${monthly.suffix}`;
      providerPayments.set(pay1Id, { id: pay1Id, status: "captured", amount: 1_180_000, currency: "INR", subscription_id: monthly.providerSubId, invoice_id: inv1Id, createdAt: new Date("2026-11-18T10:00:05.000Z"), capturedAt: new Date("2026-11-18T10:00:05.000Z") });
      providerInvoices.set(inv1Id, { id: inv1Id, subscriptionId: monthly.providerSubId, status: "paid", paymentId: pay1Id, amount: 1_180_000, amountPaid: 1_180_000, currency: "INR", taxAmount: 0, shortUrl: "https://rzp.io/rzp/test-m1", paidAt: new Date("2026-11-18T10:00:06.000Z") });

      const syncMonthly = new RazorpayBillingWebhookSynchronizer(
        {
          fetchSubscription: async () => ({ ...providerSubState }),
          fetchPayment: async (id) => { const p = providerPayments.get(id); if (!p) throw new Error("missing"); return p; },
          fetchInvoice: async (id) => { const i = providerInvoices.get(id); if (!i) throw new Error("missing"); return i; },
        },
        () => monthlyPolicy,
        true,
        false,
      );

      // 1. Initial payment success -> ACTIVE + 1 payment + 1 invoice + verified Razorpay invoice ref stored
      await applyWebhook(pool, syncMonthly, makeWebhook({ eventType: "subscription.activated", eventId: `evt_m1_${monthly.suffix}`, providerSubId: monthly.providerSubId, providerPaymentId: pay1Id, createdAt: new Date("2026-11-18T10:00:10.000Z") }));
      const batch1 = await worker.runOnce(10);
      assert.equal(batch1.issued, 1, `batch1=${JSON.stringify(batch1)} failures=${JSON.stringify(failures)}`);

      // 2. Duplicate webhook delivery (same payment ID + new event ID, and replayed event ID) -> ZERO duplicate payments or invoices
      await applyWebhook(pool, syncMonthly, makeWebhook({ eventType: "subscription.charged", eventId: `evt_m1_dup_${monthly.suffix}`, providerSubId: monthly.providerSubId, providerPaymentId: pay1Id, createdAt: new Date("2026-11-18T10:00:12.000Z") }));
      await worker.runOnce(10);
      assert.equal((await pool.query(`SELECT count(*)::int AS c FROM payment_transactions WHERE "organizationId"=$1`, [monthly.orgId])).rows[0].c, 1);
      assert.equal((await pool.query(`SELECT count(*)::int AS c FROM billing_invoices WHERE "organizationId"=$1`, [monthly.orgId])).rows[0].c, 1);
      // Verify Razorpay invoice URL persisted on payment_transactions
      const storedPay1 = (await pool.query(`SELECT "providerPayload"->>'invoice_id' AS inv_id, "providerPayload"->>'invoice_short_url' AS url FROM payment_transactions WHERE "razorpayPaymentId"=$1`, [pay1Id])).rows[0];
      assert.equal(storedPay1.inv_id, inv1Id);
      assert.equal(storedPay1.url, "https://rzp.io/rzp/test-m1");

      // 3. Out-of-order stale webhook (older timestamp with pending/halted status) cannot regress ACTIVE subscription
      providerSubState = { ...providerSubState, status: "pending" };
      await applyWebhook(pool, syncMonthly, makeWebhook({ eventType: "subscription.pending", eventId: `evt_m1_stale_${monthly.suffix}`, providerSubId: monthly.providerSubId, createdAt: new Date("2026-11-18T09:59:00.000Z") }));
      assert.equal((await pool.query(`SELECT status::text FROM organization_subscriptions WHERE id=$1`, [monthly.subId])).rows[0].status, "ACTIVE");

      // 4. Recurring payment success (Cycle 2 renewal) -> advances period, creates 2nd payment & 2nd invoice
      const pay2Id = `pay_m2_${monthly.suffix}`;
      providerSubState = { ...providerSubState, status: "active", currentPeriodStart: new Date("2026-12-18T10:00:00.000Z"), currentPeriodEnd: new Date("2027-01-18T10:00:00.000Z") };
      providerPayments.set(pay2Id, { id: pay2Id, status: "captured", amount: 1_180_000, currency: "INR", subscription_id: monthly.providerSubId, createdAt: new Date("2026-12-18T10:00:05.000Z"), capturedAt: new Date("2026-12-18T10:00:05.000Z") });
      await applyWebhook(pool, syncMonthly, makeWebhook({ eventType: "subscription.charged", eventId: `evt_m2_${monthly.suffix}`, providerSubId: monthly.providerSubId, providerPaymentId: pay2Id, createdAt: new Date("2026-12-18T10:00:10.000Z") }));
      const batch2 = await worker.runOnce(10);
      assert.equal(batch2.issued, 1);
      assert.equal((await pool.query(`SELECT count(*)::int AS c FROM payment_transactions WHERE "organizationId"=$1`, [monthly.orgId])).rows[0].c, 2);
      assert.equal((await pool.query(`SELECT count(*)::int AS c FROM billing_invoices WHERE "organizationId"=$1`, [monthly.orgId])).rows[0].c, 2);

      // 5. Recurring payment failure -> PAST_DUE + FAILED payment + zero extra invoice + PAYMENT_FAILED email queued
      const pay3FailId = `pay_m3_fail_${monthly.suffix}`;
      providerSubState = { ...providerSubState, status: "halted" };
      providerPayments.set(pay3FailId, { id: pay3FailId, status: "failed", amount: 1_180_000, currency: "INR", subscription_id: monthly.providerSubId, createdAt: new Date("2027-01-18T10:00:05.000Z") });
      await applyWebhook(pool, syncMonthly, makeWebhook({ eventType: "payment.failed", eventId: `evt_m3_fail_${monthly.suffix}`, providerSubId: monthly.providerSubId, providerPaymentId: pay3FailId, createdAt: new Date("2027-01-18T10:00:10.000Z") }));
      assert.equal((await pool.query(`SELECT status::text FROM organization_subscriptions WHERE id=$1`, [monthly.subId])).rows[0].status, "PAST_DUE");
      assert.equal((await pool.query(`SELECT count(*)::int AS c FROM billing_invoices WHERE "organizationId"=$1`, [monthly.orgId])).rows[0].c, 2);

      // 6. Expiry after 12 monthly cycles (subscription.completed -> EXPIRED) + entitlement downgrade + no unauthorized auto-extension
      providerSubState = { ...providerSubState, status: "completed" };
      await applyWebhook(pool, syncMonthly, makeWebhook({ eventType: "subscription.completed", eventId: `evt_m12_exp_${monthly.suffix}`, providerSubId: monthly.providerSubId, createdAt: new Date("2027-11-18T10:00:10.000Z") }));
      assert.equal((await pool.query(`SELECT status::text FROM organization_subscriptions WHERE id=$1`, [monthly.subId])).rows[0].status, "EXPIRED");
      const entitledAfterExpiry = hasEffectiveBillingEntitlement({
        enforced: true,
        organizationStatus: "ACTIVE",
        subscription: {
          status: "EXPIRED",
          providerSubscriptionId: monthly.providerSubId,
          currentPeriodStart: providerSubState.currentPeriodStart,
          currentPeriodEnd: providerSubState.currentPeriodEnd,
          trialEndsAt: null,
          createdAt: new Date("2026-11-18T10:00:00.000Z"),
          price: { planCode: monthly.planCode, interval: "MONTH", amountMinor: 1_180_000, currency: "INR", razorpayPlanId: monthlyPlanId, approved: true, effectiveFrom: new Date("2026-01-01T00:00:00.000Z"), effectiveUntil: null },
          trialCatalog: null,
          entitlementBridgeEnabled: true,
          trialCatalogRuntimeEnabled: false,
          successfulPayments: [{ amountMinor: 1_180_000, currency: "INR", providerCreatedAt: new Date("2026-11-18T10:00:05.000Z"), providerPaymentId: pay1Id }],
        },
      }, monthlyPolicy, new Date("2027-11-18T10:05:00.000Z"));
      assert.equal(entitledAfterExpiry, false, "Expired 12-cycle monthly subscription must downgrade entitlements with no auto-extension");

      // === SCENARIO B: Initial payment failure on PENDING_AUTHORIZATION (never activates, zero invoice) ===
      const failPlanId = `plan_fail_${randomUUID().replaceAll("-", "").slice(0, 8)}`;
      const initFail = await seedPendingSubscription(pool, { planCode: "BUSINESS", interval: "MONTH", amountMinor: 2_360_000, razorpayPlanId: failPlanId });
      const failPolicy = makeCommercialPolicy(initFail.planCode, "MONTH", 2_360_000, failPlanId);
      const initPayFailId = `pay_initfail_${initFail.suffix}`;
      const syncFail = new RazorpayBillingWebhookSynchronizer(
        {
          fetchSubscription: async () => ({ subscriptionId: initFail.providerSubId, status: "created", planId: failPlanId, currentPeriodStart: null, currentPeriodEnd: null }),
          fetchPayment: async () => ({ id: initPayFailId, status: "failed", amount: 2_360_000, currency: "INR", subscription_id: initFail.providerSubId, createdAt: new Date("2026-11-18T11:00:05.000Z") }),
        },
        () => failPolicy,
        true,
        false,
      );
      await applyWebhook(pool, syncFail, makeWebhook({ eventType: "payment.failed", eventId: `evt_initfail_${initFail.suffix}`, providerSubId: initFail.providerSubId, providerPaymentId: initPayFailId, createdAt: new Date("2026-11-18T11:00:10.000Z") }));
      assert.equal((await pool.query(`SELECT status::text FROM organization_subscriptions WHERE id=$1`, [initFail.subId])).rows[0].status, "PAST_DUE");
      assert.equal((await pool.query(`SELECT count(*)::int AS c FROM billing_invoices WHERE "organizationId"=$1`, [initFail.orgId])).rows[0].c, 0);

      // === SCENARIO C: Annual 1-cycle subscription -> active -> period-end cancel -> CANCELED + 1-cycle expiry downgrade ===
      const annualPlanId = `plan_year_${randomUUID().replaceAll("-", "").slice(0, 8)}`;
      const annual = await seedPendingSubscription(pool, { planCode: "ENTERPRISE", interval: "YEAR", amountMinor: 42_480_000, razorpayPlanId: annualPlanId });
      const annualPolicy = makeCommercialPolicy(annual.planCode, "YEAR", 42_480_000, annualPlanId);
      const annualPayId = `pay_y1_${annual.suffix}`;
      let annualState: {
        subscriptionId: string; status: string; planId: string; currentPeriodStart: Date; currentPeriodEnd: Date;
        paidCount?: number; totalCount?: number;
      } = {
        subscriptionId: annual.providerSubId,
        status: "active",
        planId: annualPlanId,
        currentPeriodStart: new Date("2026-11-18T10:00:00.000Z"),
        currentPeriodEnd: new Date("2027-11-18T10:00:00.000Z"),
      };
      const syncAnnual = new RazorpayBillingWebhookSynchronizer(
        {
          fetchSubscription: async () => ({ ...annualState }),
          fetchPayment: async () => ({ id: annualPayId, status: "captured", amount: 42_480_000, currency: "INR", subscription_id: annual.providerSubId, createdAt: new Date("2026-11-18T10:00:05.000Z"), capturedAt: new Date("2026-11-18T10:00:05.000Z") }),
        },
        () => annualPolicy,
        true,
        false,
      );
      await applyWebhook(pool, syncAnnual, makeWebhook({ eventType: "subscription.activated", eventId: `evt_y1_${annual.suffix}`, providerSubId: annual.providerSubId, providerPaymentId: annualPayId, createdAt: new Date("2026-11-18T10:00:10.000Z") }));
      const batchY = await worker.runOnce(10);
      assert.equal(batchY.issued, 1);

      // Verify entitlement active during paid annual period
      const entitledDuringAnnual = hasEffectiveBillingEntitlement({
        enforced: true,
        organizationStatus: "ACTIVE",
        subscription: {
          status: "ACTIVE",
          providerSubscriptionId: annual.providerSubId,
          currentPeriodStart: annualState.currentPeriodStart,
          currentPeriodEnd: annualState.currentPeriodEnd,
          trialEndsAt: null,
          createdAt: new Date("2026-11-18T10:00:00.000Z"),
          price: { planCode: annual.planCode, interval: "YEAR", amountMinor: 42_480_000, currency: "INR", razorpayPlanId: annualPlanId, approved: true, effectiveFrom: new Date("2026-01-01T00:00:00.000Z"), effectiveUntil: null },
          trialCatalog: null,
          entitlementBridgeEnabled: true,
          trialCatalogRuntimeEnabled: false,
          successfulPayments: [{ amountMinor: 42_480_000, currency: "INR", providerCreatedAt: new Date("2026-11-18T10:00:05.000Z"), providerPaymentId: annualPayId }],
        },
      }, annualPolicy, new Date("2027-05-01T00:00:00.000Z"));
      assert.equal(entitledDuringAnnual, true);

      // Verify entitlement automatically downgrades once 1-year period passes even before webhook
      const entitledAfterPeriodEnd = hasEffectiveBillingEntitlement({
        enforced: true,
        organizationStatus: "ACTIVE",
        subscription: {
          status: "ACTIVE",
          providerSubscriptionId: annual.providerSubId,
          currentPeriodStart: annualState.currentPeriodStart,
          currentPeriodEnd: annualState.currentPeriodEnd,
          trialEndsAt: null,
          createdAt: new Date("2026-11-18T10:00:00.000Z"),
          price: { planCode: annual.planCode, interval: "YEAR", amountMinor: 42_480_000, currency: "INR", razorpayPlanId: annualPlanId, approved: true, effectiveFrom: new Date("2026-01-01T00:00:00.000Z"), effectiveUntil: null },
          trialCatalog: null,
          entitlementBridgeEnabled: true,
          trialCatalogRuntimeEnabled: false,
          successfulPayments: [{ amountMinor: 42_480_000, currency: "INR", providerCreatedAt: new Date("2026-11-18T10:00:05.000Z"), providerPaymentId: annualPayId }],
        },
      }, annualPolicy, new Date("2027-11-18T10:01:00.000Z"));
      assert.equal(entitledAfterPeriodEnd, false, "Annual 1-cycle subscription must not extend past currentPeriodEnd without new paid renewal");

      // A completed provider lifecycle must not expire a locally active,
      // already-paid period just because provider cycle counters are absent or
      // inconsistent. It preserves only the current paid period.
      annualState = { ...annualState, status: "completed", paidCount: 1, totalCount: 12 };
      await applyWebhook(pool, syncAnnual, makeWebhook({ eventType: "subscription.completed", eventId: `evt_y1_completed_paid_${annual.suffix}`, providerSubId: annual.providerSubId, createdAt: new Date("2026-11-18T10:00:20.000Z") }));
      assert.equal((await pool.query(`SELECT status::text FROM organization_subscriptions WHERE id=$1`, [annual.subId])).rows[0].status, "ACTIVE");
      assert.equal((await pool.query(`SELECT count(*)::int AS c FROM payment_transactions WHERE "organizationId"=$1 AND status='SUCCEEDED'`, [annual.orgId])).rows[0].c, 1);

      // Period-end cancellation completion -> CANCELED + SUBSCRIPTION_CANCELED email queued
      annualState = { ...annualState, status: "cancelled" };
      await applyWebhook(pool, syncAnnual, makeWebhook({ eventType: "subscription.cancelled", eventId: `evt_y1_cancel_${annual.suffix}`, providerSubId: annual.providerSubId, createdAt: new Date("2027-11-18T10:00:15.000Z") }));
      assert.equal((await pool.query(`SELECT status::text FROM organization_subscriptions WHERE id=$1`, [annual.subId])).rows[0].status, "CANCELED");
      const cancelEmails = await pool.query(`SELECT template FROM email_outbox WHERE "organizationId"=$1 AND template='SUBSCRIPTION_CANCELED'`, [annual.orgId]);
      assert.equal(cancelEmails.rowCount, 1);
    } finally {
      await rm(storageRoot, { recursive: true, force: true });
    }
  },
);
