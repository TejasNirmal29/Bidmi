import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool } from "pg";
import { shutdownDb } from "@/lib/prisma.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { PrismaBillingRepository } from "../repositories/billing.repository.mts";
import { PrismaCustomerBillingRepository } from "../repositories/customer-billing.repository.mts";
import { PostgresCheckoutVerificationRepository } from "../repositories/checkout-verification.repository.mts";
import { CheckoutVerificationService } from "../services/checkout-verification.service.mts";
import { BillingInvoiceIssuanceService } from "../services/billing-invoice-issuance.service.mts";
import { PdfKitBillingInvoiceRenderer } from "../services/billing-invoice-pdf.mts";
import { PrivateInvoiceDocumentStore } from "../services/private-invoice-document-store.mts";
import { PostgresBillingInvoiceIssuanceRepository } from "../repositories/billing-invoice-issuance.repository.mts";
import { PostgresBillingInvoiceReconciliationRepository } from "../repositories/billing-invoice-reconciliation.repository.mts";
import { BillingInvoiceReconciliationWorker } from "../services/billing-invoice-reconciliation.worker.mts";
import { PostgresInvoiceJurisdictionResolver, PostgresInvoiceNumberAllocator } from "../repositories/billing-invoice-policy.repository.mts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 4 }) : undefined;
const keySecret = "phase3b-integration-test-secret";
const now = new Date();

after(async () => {
  await pool?.end();
  if (databaseUrl) await shutdownDb();
});

test("customer billing reads and checkout verification remain organization-scoped and durable", {
  skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database",
}, async () => {
  assert.ok(pool);
  const orgA = randomUUID();
  const orgB = randomUUID();
  const planId = randomUUID();
  const planCode = `PHASE3B_${randomUUID().replaceAll("-", "")}`;
  const providerPlanId = `plan_${randomUUID().replaceAll("-", "")}`;
  const commercialPolicy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: APPROVED_TEST_COMMERCIAL_POLICY.prices.map((price) => ({ ...price, planCode, razorpayPlanId: providerPlanId })),
  };
  const customerA = randomUUID();
  const customerB = randomUUID();
  const priceId = randomUUID();
  const slugA = `p3b-org-a-${orgA}`;
  const slugB = `p3b-org-b-${orgB}`;
  const providerCustomerA = `cust_${randomUUID().replaceAll("-", "")}`;
  const providerCustomerB = `cust_${randomUUID().replaceAll("-", "")}`;
  let subscriptionId: string | undefined;
  let providerOperationId: string | undefined;
  let invoiceId: string | undefined;
  let invoiceStorageRoot: string | undefined;
  let invoiceNumberSeriesId: string | undefined;
  let jurisdictionPolicyId: string | undefined;
  try {
    await pool.query(`INSERT INTO plans (id,code,name,"isActive","isInternal","publicationStatus","updatedAt") VALUES ($1,$2,'Test plan',true,false,'PUBLIC',$3)`, [planId, planCode, now]);
    await pool.query(`INSERT INTO organizations (id,name,slug,"planId","companyName","companyAddress","companyCity","companyState","companyPincode","companyGstNumber","updatedAt") VALUES ($1,'Portal org A',$2,$3,'Portal org A','Buyer Road 1','Bengaluru','Karnataka','560001','29AACCB1234C1Z1',$4),($5,'Portal org B',$6,$3,'Portal org B','Buyer Road 2','Bengaluru','Karnataka','560001',NULL,$4)`, [orgA, slugA, planId, now, orgB, slugB]);
    await pool.query(`INSERT INTO billing_customers (id,"organizationId","razorpayCustomerId","updatedAt") VALUES ($1,$2,$3,$4),($5,$6,$7,$4)`, [customerA, orgA, providerCustomerA, now, customerB, orgB, providerCustomerB]);
    await pool.query(`INSERT INTO plan_prices (id,"planId",interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt") VALUES ($1,$2,'MONTH','INR',100,true,$3,($4::timestamptz AT TIME ZONE 'UTC'),($4::timestamptz AT TIME ZONE 'UTC'))`, [priceId, planId, providerPlanId, now]);

    const billingRepository = new PrismaBillingRepository();
    const pending = await billingRepository.createPendingSubscription({
      organizationId: orgA,
      actorUserId: "phase3b-test-buyer-admin",
      billingCustomerId: customerA,
      planPriceId: priceId,
      idempotencyKey: "phase3b-portal-checkout",
      commercialPolicy,
    });
    subscriptionId = pending.id;
    const providerSubscriptionId = `sub_${randomUUID().replaceAll("-", "")}`;
    await billingRepository.attachProviderSubscription({ organizationId: orgA, subscriptionId, providerSubscriptionId });

    providerOperationId = randomUUID();
    await pool.query(`
      INSERT INTO billing_provider_operations (id,"organizationId",product,"operationType","idempotencyKey","providerMode","requestFingerprint",state,"attemptCount","reconciliationStatus","createdAt","updatedAt","providerObjectId")
      VALUES ($1,$2,'BIDMI_CORE','SUBSCRIPTION_CREATE','phase3b-portal-checkout','RAZORPAY_TEST',$3,'SUCCEEDED',1,'RECONCILED',$4,$4,$5)
    `, [providerOperationId, orgA, "a".repeat(64), now, providerSubscriptionId]);

    const queryRepository = new PrismaCustomerBillingRepository();
    const trialOrganizationId = randomUUID();
    await pool.query(`INSERT INTO organizations (id,name,slug,"planId","companyName","companyAddress","companyCity","companyState","companyPincode",status,"updatedAt") VALUES ($1,'Portal trial org',$2,$3,'Portal trial org','Buyer Road 3','Bengaluru','Karnataka','560001','TRIAL',$4)`, [trialOrganizationId, `p3b-trial-${trialOrganizationId}`, planId, now]);
    const trialCatalog = await queryRepository.listCurrentPlans(trialOrganizationId);
    assert.equal(trialCatalog.hasBillingCustomer, true);
    assert.equal(trialCatalog.plans.some((plan) => plan.code === planCode), true);
    const suspendedOrganizationId = randomUUID();
    await pool.query(`INSERT INTO organizations (id,name,slug,"planId","companyName","companyAddress","companyCity","companyState","companyPincode",status,"updatedAt") VALUES ($1,'Portal suspended org',$2,$3,'Portal suspended org','Buyer Road 4','Bengaluru','Karnataka','560001','SUSPENDED',$4)`, [suspendedOrganizationId, `p3b-suspended-${suspendedOrganizationId}`, planId, now]);
    const suspendedCatalog = await queryRepository.listCurrentPlans(suspendedOrganizationId);
    assert.equal(suspendedCatalog.hasBillingCustomer, false);
    assert.equal(suspendedCatalog.plans.length, 0);
    const ownerSubscription = await queryRepository.getSubscription(orgA, { limit: 20, offset: 0 });
    const otherSubscription = await queryRepository.getSubscription(orgB, { limit: 20, offset: 0 });
    assert.equal(ownerSubscription?.subscription?.id, subscriptionId);
    assert.equal(ownerSubscription?.subscription?.status, "PENDING_AUTHORIZATION");
    assert.equal(otherSubscription?.subscription, null);
    assert.equal((await queryRepository.getCheckoutOperation(orgA, providerOperationId))?.subscriptionStatus, "PENDING_AUTHORIZATION");
    assert.equal(await queryRepository.getCheckoutOperation(orgB, providerOperationId), null);
    assert.equal((await queryRepository.listPayments(orgB, { limit: 10, offset: 0 })).total, 0);

    const paymentId = `pay_${randomUUID().replaceAll("-", "")}`;
    const signature = createHmac("sha256", keySecret).update(`${paymentId}|${providerSubscriptionId}`).digest("hex");
    const periodStart = new Date(now.getTime() - 60_000);
    const periodEnd = new Date(now.getTime() + 30 * 86_400_000);
    const provider = {
      fetchSubscription: async (id: string) => ({ subscriptionId: id, status: "active", planId: providerPlanId, currentPeriodStart: periodStart, currentPeriodEnd: periodEnd }),
      fetchPayment: async (id: string) => ({ id, status: "captured", amount: 100, currency: "INR", subscription_id: providerSubscriptionId, createdAt: now, capturedAt: now }),
    };
    const verification = new CheckoutVerificationService(new PostgresCheckoutVerificationRepository(), provider, keySecret, commercialPolicy, {
      activate: async () => ({ previousPlanId: planId, newPlanId: planId, replayed: false }),
    }, true);
    await assert.rejects(verification.verify({
      organizationId: orgB, actorUserId: "phase3b-other-admin", paymentId,
      subscriptionId: providerSubscriptionId, signature,
    }));
    const applied = await verification.verify({
      organizationId: orgA, actorUserId: "phase3b-test-buyer-admin", paymentId,
      subscriptionId: providerSubscriptionId, signature,
    });
    assert.equal(applied.status, "ACTIVE");
    assert.equal(applied.paymentStatus, "SUCCEEDED");
    const replay = await verification.verify({
      organizationId: orgA, actorUserId: "phase3b-test-buyer-admin", paymentId,
      subscriptionId: providerSubscriptionId, signature,
    });
    assert.equal(replay.status, "ACTIVE");
    const finalRows = await pool.query<{ status: string; planId: string; payments: string }>(`
      SELECT sub.status,organization."planId",(SELECT count(*)::text FROM payment_transactions payment WHERE payment."subscriptionId"=sub.id) AS payments
      FROM organization_subscriptions sub JOIN organizations organization ON organization.id=sub."organizationId"
      WHERE sub.id=$1 AND sub."organizationId"=$2
    `, [subscriptionId, orgA]);
    assert.deepEqual(finalRows.rows[0], { status: "ACTIVE", planId, payments: "1" });
    assert.equal((await queryRepository.listPayments(orgA, { limit: 10, offset: 0 })).total, 1);
    const payment = await pool.query<{ id: string }>(`SELECT id FROM payment_transactions WHERE "organizationId"=$1 AND "subscriptionId"=$2 LIMIT 1`, [orgA, subscriptionId]);
    const queued = await pool.query<{ id: string; status: string }>(`SELECT id,status FROM billing_invoice_reconciliation_jobs WHERE "organizationId"=$1 AND "paymentId"=$2`, [orgA, payment.rows[0]!.id]);
    assert.equal(queued.rowCount, 1);
    assert.equal(queued.rows[0]?.status, "PENDING");
    const invoiceRepository = new PostgresBillingInvoiceIssuanceRepository(pool);
    const invoiceContext = await invoiceRepository.findVerifiedPayment(orgA, payment.rows[0]!.id);
    assert.ok(invoiceContext);
    const jurisdictionResolver = new PostgresInvoiceJurisdictionResolver(pool);
    await assert.rejects(() => jurisdictionResolver.resolve(invoiceContext), /TAX_JURISDICTION_POLICY_PENDING/);
    jurisdictionPolicyId = randomUUID();
    await pool.query(`INSERT INTO billing_tax_jurisdiction_policies (id,"organizationId","approvalRef",classification,"placeOfSupplyCode",treatment,"isApproved","effectiveFrom","createdAt","updatedAt") VALUES ($1,$2,'SYNTHETIC-JURISDICTION','SYNTHETIC_SERVICE','29','CGST_SGST',true,($3::timestamptz AT TIME ZONE 'UTC'),($3::timestamptz AT TIME ZONE 'UTC'),($3::timestamptz AT TIME ZONE 'UTC'))`, [jurisdictionPolicyId, orgA, now]);
    invoiceNumberSeriesId = randomUUID();
    await pool.query(`INSERT INTO billing_invoice_number_series (id,"approvalRef",prefix,"numberFormat","nextValue","isApproved","effectiveFrom","createdAt","updatedAt") VALUES ($1,'SYNTHETIC-SERIES','BIDMI-TEST','{prefix}/{year}/{number}',1,true,($2::timestamptz AT TIME ZONE 'UTC'),($2::timestamptz AT TIME ZONE 'UTC'),($2::timestamptz AT TIME ZONE 'UTC'))`, [invoiceNumberSeriesId, now]);
    const numberAllocator = new PostgresInvoiceNumberAllocator(pool);
    const allocatedNumbers = await Promise.all(Array.from({ length: 4 }, () => numberAllocator.allocate({ context: invoiceContext, issuedAt: now, approvedNumberingReference: "SYNTHETIC-SERIES" })));
    assert.equal(new Set(allocatedNumbers).size, 4);
    invoiceStorageRoot = await mkdtemp(path.join(tmpdir(), "bidmi-invoice-integration-"));
    const privateStore = new PrivateInvoiceDocumentStore(invoiceStorageRoot);
    let failStorageOnce = true;
    const retryableStore = {
      putIfAbsent: async (key: string, contents: Buffer) => {
        if (failStorageOnce) { failStorageOnce = false; throw new Error("SYNTHETIC_STORAGE_UNAVAILABLE"); }
        return privateStore.putIfAbsent(key, contents);
      },
    };
    const invoiceService = new BillingInvoiceIssuanceService(
      invoiceRepository,
      {
        tax: { approved: true, decisionRef: "SYNTHETIC-TAX-APPROVAL", pricingMode: "INCLUSIVE", rateBasisPoints: 1_800, taxRateSource: "SYNTHETIC-RATE-SOURCE", complianceReference: "SYNTHETIC-TAX-COMPLIANCE" },
        invoice: { approved: true, decisionRef: "SYNTHETIC-INVOICE-APPROVAL", issuer: "Synthetic BID MI issuer", authoritativeDocument: "APPLICATION", numberingPolicy: "SYNTHETIC-SERIES", complianceReference: "SYNTHETIC-INVOICE-COMPLIANCE" },
        supplier: { legalName: "Synthetic BID MI supplier", address: "Test supplier address", stateCode: "29", gstin: "29ABCDE1234F1Z5" },
      },
      (context) => jurisdictionResolver.resolve(context),
      numberAllocator,
      new PdfKitBillingInvoiceRenderer(),
      retryableStore,
      () => now,
    );
    const failures: string[] = [];
    const worker = new BillingInvoiceReconciliationWorker(new PostgresBillingInvoiceReconciliationRepository(pool), invoiceService, (code) => failures.push(code));
    // Earlier integration fixtures may leave unrelated pending jobs in the shared disposable database.
    // Put this synthetic job first and claim only one so the assertion stays scoped to its own payment.
    await pool.query(`UPDATE billing_invoice_reconciliation_jobs SET "createdAt"='2000-01-01T00:00:00Z' WHERE id=$1`, [queued.rows[0]!.id]);
    const failedAttempt = await worker.runOnce(1);
    assert.deepEqual(failedAttempt, { claimed: 1, issued: 0, retried: 0, policyBlocked: 1 });
    assert.deepEqual(failures, ["NON_LIVE_PAYMENT_LEGAL_INVOICE_BLOCKED"]);
    const retryState = await pool.query<{ status: string; lastErrorCode: string }>(`SELECT status,"lastErrorCode" FROM billing_invoice_reconciliation_jobs WHERE id=$1`, [queued.rows[0]!.id]);
    assert.deepEqual(retryState.rows[0], { status: "POLICY_BLOCKED", lastErrorCode: "NON_LIVE_PAYMENT_LEGAL_INVOICE_BLOCKED" });
    assert.equal(await invoiceRepository.findByPayment(orgA, payment.rows[0]!.id), null);
    assert.equal((await queryRepository.listInvoices(orgA, { limit: 10, offset: 0 })).total, 0);
  } finally {
    // Disposable test database is destroyed after the suite; leave immutable billing_payment_contexts
    // and RESTRICT-protected financial/subscription records intact.
    if (invoiceStorageRoot) await rm(invoiceStorageRoot, { recursive: true, force: true });
  }
});
