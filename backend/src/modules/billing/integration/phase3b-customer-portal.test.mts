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
    await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,$2,'Test plan',$3)`, [planId, planCode, now]);
    await pool.query(`INSERT INTO organizations (id,name,slug,"planId","companyName","companyAddress","companyCity","companyState","companyPincode","companyGstNumber","updatedAt") VALUES ($1,'Portal org A',$2,$3,'Portal org A','Buyer Road 1','Bengaluru','Karnataka','560001','29AACCB1234C1Z1',$4),($5,'Portal org B',$6,$3,'Portal org B','Buyer Road 2','Bengaluru','Karnataka','560001',NULL,$4)`, [orgA, slugA, planId, now, orgB, slugB]);
    await pool.query(`INSERT INTO billing_customers (id,"organizationId","razorpayCustomerId","updatedAt") VALUES ($1,$2,$3,$4),($5,$6,$7,$4)`, [customerA, orgA, providerCustomerA, now, customerB, orgB, providerCustomerB]);
    await pool.query(`INSERT INTO plan_prices (id,"planId",interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt") VALUES ($1,$2,'MONTH','INR',100,true,$3,$4,$4)`, [priceId, planId, providerPlanId, now]);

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
    const provider = {
      fetchSubscription: async (id: string) => ({ subscriptionId: id, status: "active", planId: providerPlanId }),
      fetchPayment: async (id: string) => ({ id, status: "captured", amount: 100, currency: "INR", subscription_id: providerSubscriptionId, createdAt: new Date() }),
    };
    const verification = new CheckoutVerificationService(new PostgresCheckoutVerificationRepository(), provider, keySecret, commercialPolicy, undefined, true);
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
    await pool.query(`INSERT INTO billing_tax_jurisdiction_policies (id,"organizationId","approvalRef",classification,"placeOfSupplyCode",treatment,"isApproved","effectiveFrom","createdAt","updatedAt") VALUES ($1,$2,'SYNTHETIC-JURISDICTION','SYNTHETIC_SERVICE','29','CGST_SGST',true,$3,$3,$3)`, [jurisdictionPolicyId, orgA, now]);
    invoiceNumberSeriesId = randomUUID();
    await pool.query(`INSERT INTO billing_invoice_number_series (id,"approvalRef",prefix,"numberFormat","nextValue","isApproved","effectiveFrom","createdAt","updatedAt") VALUES ($1,'SYNTHETIC-SERIES','BIDMI-TEST','{prefix}/{year}/{number}',1,true,$2,$2,$2)`, [invoiceNumberSeriesId, now]);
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
    const worker = new BillingInvoiceReconciliationWorker(new PostgresBillingInvoiceReconciliationRepository(pool), invoiceService);
    // Earlier integration fixtures may leave unrelated pending jobs in the shared disposable database.
    // Put this synthetic job first and claim only one so the assertion stays scoped to its own payment.
    await pool.query(`UPDATE billing_invoice_reconciliation_jobs SET "createdAt"='2000-01-01T00:00:00Z' WHERE id=$1`, [queued.rows[0]!.id]);
    const failedAttempt = await worker.runOnce(1);
    assert.deepEqual(failedAttempt, { claimed: 1, issued: 0, retried: 1, policyBlocked: 0 });
    const retryState = await pool.query<{ status: string; lastErrorCode: string }>(`SELECT status,"lastErrorCode" FROM billing_invoice_reconciliation_jobs WHERE id=$1`, [queued.rows[0]!.id]);
    assert.deepEqual(retryState.rows[0], { status: "RETRY", lastErrorCode: "DOCUMENT_OR_FINALIZATION_FAILED" });
    await pool.query(`UPDATE billing_invoice_reconciliation_jobs SET "nextAttemptAt"=now() WHERE id=$1 AND status='RETRY'`, [queued.rows[0]!.id]);
    const issued = await worker.runOnce(1);
    assert.deepEqual(issued, { claimed: 1, issued: 1, retried: 0, policyBlocked: 0 });
    const invoice = await invoiceRepository.findByPayment(orgA, payment.rows[0]!.id);
    assert.ok(invoice);
    invoiceId = invoice.id;
    assert.equal(invoice.status, "ISSUED");
    const queueResult = await pool.query<{ status: string }>(`SELECT status FROM billing_invoice_reconciliation_jobs WHERE id=$1`, [queued.rows[0]!.id]);
    assert.equal(queueResult.rows[0]?.status, "ISSUED");
    const issuedRetry = await invoiceService.issue(orgA, payment.rows[0]!.id);
    assert.equal(issuedRetry.status, "ALREADY_ISSUED");
    await assert.rejects(() => invoiceService.issue(orgB, payment.rows[0]!.id));
    const ownerInvoices = await queryRepository.listInvoices(orgA, { limit: 10, offset: 0 });
    const otherInvoices = await queryRepository.listInvoices(orgB, { limit: 10, offset: 0 });
    assert.equal(ownerInvoices.total, 1);
    assert.equal(ownerInvoices.items[0]?.status, "ISSUED");
    assert.equal(ownerInvoices.items[0]?.documentAvailable, true);
    assert.equal(ownerInvoices.items[0]?.subtotalMinor, 85);
    assert.equal(ownerInvoices.items[0]?.taxMinor, 15);
    assert.equal(ownerInvoices.items[0]?.totalMinor, 100);
    assert.equal(otherInvoices.total, 0);
    const storedDocument = await new PrivateInvoiceDocumentStore(invoiceStorageRoot).read(`billing-invoices/${orgA}/${invoiceId}.pdf`);
    assert.equal(storedDocument.subarray(0, 4).toString("ascii"), "%PDF");
    assert.equal(createHash("sha256").update(storedDocument).digest("hex"), invoice.documentSha256);
    const audit = await pool.query(`SELECT 1 FROM billing_audit_logs WHERE "organizationId"=$1 AND "entityType"='BillingInvoice' AND "entityId"=$2 AND action='CORE_INVOICE_ISSUED'`, [orgA, invoiceId]);
    assert.equal(audit.rowCount, 1);
    await assert.rejects(() => pool.query(`UPDATE billing_invoices SET "totalMinor"=101 WHERE id=$1 AND "organizationId"=$2`, [invoiceId, orgA]),
      (error: unknown) => Boolean(error && typeof error === "object" && "constraint" in error && error.constraint === "billing_invoices_snapshot_immutable"));
  } finally {
    if (providerOperationId) await pool.query(`DELETE FROM billing_provider_operations WHERE id=$1 AND "organizationId"=$2`, [providerOperationId, orgA]);
    if (subscriptionId) {
      await pool.query(`DELETE FROM billing_invoices WHERE "organizationId"=$1 AND "paymentId" IN (SELECT id FROM payment_transactions WHERE "organizationId"=$1 AND "subscriptionId"=$2)`, [orgA, subscriptionId]);
      if (invoiceId) await pool.query(`DELETE FROM billing_audit_logs WHERE "organizationId"=$1 AND "entityType"='BillingInvoice' AND "entityId"=$2`, [orgA, invoiceId]);
      await pool.query(`DELETE FROM billing_invoice_reconciliation_jobs WHERE "organizationId"=$1 AND "paymentId" IN (SELECT id FROM payment_transactions WHERE "organizationId"=$1 AND "subscriptionId"=$2)`, [orgA, subscriptionId]);
      await pool.query(`DELETE FROM billing_audit_logs WHERE "organizationId"=$1 AND "entityId" IN (SELECT id FROM payment_transactions WHERE "organizationId"=$1)`, [orgA]);
      await pool.query(`DELETE FROM billing_audit_logs WHERE "organizationId"=$1 AND "entityId"=$2`, [orgA, subscriptionId]);
      await pool.query(`DELETE FROM payment_transactions WHERE "organizationId"=$1 AND "subscriptionId"=$2`, [orgA, subscriptionId]);
      await pool.query(`DELETE FROM subscription_history WHERE "subscriptionId"=$1`, [subscriptionId]);
      await pool.query(`DELETE FROM organization_subscriptions WHERE id=$1 AND "organizationId"=$2`, [subscriptionId, orgA]);
    }
    if (jurisdictionPolicyId) await pool.query(`DELETE FROM billing_tax_jurisdiction_policies WHERE id=$1 AND "organizationId"=$2`, [jurisdictionPolicyId, orgA]);
    await pool.query(`DELETE FROM billing_customers WHERE "organizationId" IN ($1,$2)`, [orgA, orgB]);
    await pool.query(`DELETE FROM organizations WHERE id IN ($1,$2)`, [orgA, orgB]);
    await pool.query(`DELETE FROM plan_prices WHERE id=$1`, [priceId]);
    await pool.query(`DELETE FROM plans WHERE id=$1`, [planId]);
    if (invoiceNumberSeriesId) await pool.query(`DELETE FROM billing_invoice_number_series WHERE id=$1`, [invoiceNumberSeriesId]);
    if (invoiceStorageRoot) await rm(invoiceStorageRoot, { recursive: true, force: true });
  }
});
