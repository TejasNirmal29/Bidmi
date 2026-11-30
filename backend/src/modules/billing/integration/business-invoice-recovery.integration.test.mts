import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { after, test } from "node:test";
import { Pool } from "pg";
import { BillingInvoiceIssuanceService } from "../services/billing-invoice-issuance.service.mts";
import { PdfKitBillingInvoiceRenderer } from "../services/billing-invoice-pdf.mts";
import { PrivateInvoiceDocumentStore } from "../services/private-invoice-document-store.mts";
import { PostgresBillingInvoiceIssuanceRepository } from "../repositories/billing-invoice-issuance.repository.mts";
import { PostgresInvoiceJurisdictionResolver, PostgresInvoiceNumberAllocator } from "../repositories/billing-invoice-policy.repository.mts";
import { PostgresBillingInvoiceReconciliationRepository } from "../repositories/billing-invoice-reconciliation.repository.mts";
import { persistImmutableBillingPaymentContext } from "../repositories/billing-payment-context.repository.mts";
import { BillingInvoiceReconciliationWorker } from "../services/billing-invoice-reconciliation.worker.mts";
import { readBillingInvoiceRuntimeConfiguration } from "../services/billing-invoice-runtime.mts";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 4 }) : undefined;
after(async () => { await pool?.end(); });

function extractPdfText(pdfBuffer: Buffer): string {
  const rawString = pdfBuffer.toString("latin1");
  const matches = [...rawString.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)];
  let extracted = "";
  for (const match of matches) {
    try {
      const decompressed = zlib.inflateSync(Buffer.from(match[1], "latin1")).toString("utf8");
      for (const hex of decompressed.matchAll(/<([0-9a-fA-F]+)>/g)) {
        extracted += Buffer.from(hex[1], "hex").toString("utf8");
      }
      extracted += " " + decompressed;
    } catch {
      extracted += " " + match[1];
    }
  }
  return extracted;
}

test(
  "historical Basic and Business payment invoices remain attributable after sequential upgrades to Enterprise",
  { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" },
  async () => {
    assert.ok(pool);
    const storageRoot = await mkdtemp(path.join(tmpdir(), "bidmi-biz-inv-recovery-"));
    try {
      const now = new Date("2026-11-18T10:00:00.000Z");
      const planId = randomUUID();
      const priceId = randomUUID();
      const basicPlanId = randomUUID();
      const basicPriceId = randomUUID();
      const enterprisePlanId = randomUUID();
      const enterprisePriceId = randomUUID();
      const orgId = randomUUID();
      const customerId = randomUUID();
      const subId = randomUUID();
      const paymentId = randomUUID();
      const basicPaymentId = randomUUID();
      const jobId = randomUUID();
      const suffix = randomUUID().replaceAll("-", "").slice(0, 12);

      // Seed local synthetic invoice number series at nextValue = 27
      await pool.query(`
        INSERT INTO billing_invoice_number_series (id,"approvalRef",prefix,"numberFormat","nextValue","isApproved","effectiveFrom","createdAt","updatedAt")
        VALUES ($1,'LOCAL-SYNTHETIC-INVOICE-SERIES-ONLY','BIDMI-LOCAL','{prefix}/{year}/{number}',27,true,$2,$2,$2)
        ON CONFLICT ("approvalRef") DO UPDATE SET "nextValue"=27,"isApproved"=true
      `, [randomUUID(), new Date("2026-01-01T00:00:00.000Z")]);

      await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,$2,'Business',$3)`, [planId, `BIZ_${suffix}`, now]);
      await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,$2,'Basic',$3),($4,$5,'Enterprise',$3)`, [basicPlanId, `BASIC_${suffix}`, now, enterprisePlanId, `ENT_${suffix}`]);
      await pool.query(`
        INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt")
        VALUES ($1,$2,1,'MONTH','INR',2360000,true,$3,$4,$4)
      `, [priceId, planId, `plan_test_${suffix}`, new Date("2026-01-01T00:00:00.000Z")]);
      await pool.query(`
        INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt")
        VALUES ($1,$2,1,'MONTH','INR',1180000,true,$3,$4,$4),($5,$6,1,'MONTH','INR',4720000,true,$7,$4,$4)
      `, [basicPriceId, basicPlanId, `plan_basic_${suffix}`, new Date("2026-01-01T00:00:00.000Z"), enterprisePriceId, enterprisePlanId, `plan_enterprise_${suffix}`]);

      await pool.query(`
        INSERT INTO organizations (id,name,slug,"planId","billingEnforced","companyName","companyAddress","companyCity","companyState","companyPincode","companyGstNumber","updatedAt")
        VALUES ($1,'Synthetic Business Recovery Org',$2,$3,true,'Synthetic Business Recovery Ltd','1 Local Test Street','Bengaluru','Karnataka','560001','29ABCDE1234F1Z5',$4)
      `, [orgId, `biz-recovery-${suffix}`, planId, now]);

      await pool.query(`
        INSERT INTO billing_customers (id,"organizationId","contactEmail","updatedAt")
        VALUES ($1,$2,'recovery@example.invalid',$3)
      `, [customerId, orgId, now]);

      await pool.query(`
        INSERT INTO billing_tax_jurisdiction_policies (id,"organizationId","approvalRef",classification,"placeOfSupplyCode",treatment,"isApproved","effectiveFrom","createdAt","updatedAt")
        VALUES ($1,$2,$3,'SYNTHETIC_SERVICE','29','CGST_SGST',true,$4,$4,$4)
      `, [randomUUID(), orgId, `LOCAL-TAX-${suffix}`, new Date("2026-01-01T00:00:00.000Z")]);

      await pool.query(`
        INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","razorpaySubscriptionId",status,version,"currentPeriodStart","currentPeriodEnd","updatedAt")
        VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',1,$7::timestamptz,$8::timestamptz,now())
      `, [subId, orgId, customerId, basicPriceId, `sub-key-${suffix}`, `sub_basic_${suffix}`, new Date("2026-10-18T18:30:00.000Z"), new Date("2026-11-17T18:30:00.000Z")]);

      // Capture and snapshot the original Basic payment before the local subscription is upgraded.
      await pool.query(`
        INSERT INTO payment_transactions (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,$5,1180000,'INR','SUCCEEDED',$6::timestamptz,$6::timestamptz,$7::jsonb,now(),now())
      `, [basicPaymentId, orgId, subId, `basic-pay-key-${suffix}`, `pay_basic_${suffix}`, new Date("2026-10-18T10:00:00.000Z"), JSON.stringify({ subscription_plan_id: `plan_basic_${suffix}`, subscription_id: `sub_basic_${suffix}`, id: `pay_basic_${suffix}`, status: "captured" })]);
      const basicPaymentClient = await pool.connect();
      try {
        await persistImmutableBillingPaymentContext(basicPaymentClient, {
          paymentId: basicPaymentId, organizationId: orgId, purpose: "PURCHASE", executionClass: "SYNTHETIC_ONLY",
          providerPaymentId: `pay_basic_${suffix}`, providerSubscriptionId: `sub_basic_${suffix}`,
          providerPlanId: `plan_basic_${suffix}`, planPriceId: basicPriceId,
          servicePeriodStart: new Date("2026-10-17T18:30:00.000Z"), servicePeriodEnd: new Date("2026-11-17T18:30:00.000Z"), source: "INTEGRATION_FIXTURE",
        });
      } finally { basicPaymentClient.release(); }

      // Move the mutable subscription through Business and then Enterprise, as an upgrade workflow does.
      await pool.query(`UPDATE organization_subscriptions SET "planPriceId"=$2,"razorpaySubscriptionId"=$3,status='ACTIVE',version=version+1,"currentPeriodStart"=$4,"currentPeriodEnd"=$5 WHERE id=$1`,
        [subId, priceId, `sub_rec${suffix}`, now, new Date("2026-12-17T18:30:00.000Z")]);

      await pool.query(`
        INSERT INTO payment_transactions (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,$5,2360000,'INR','SUCCEEDED',$6::timestamptz,$6::timestamptz,$7::jsonb,now(),now())
      `, [paymentId, orgId, subId, `pay-key-${suffix}`, `pay_rec${suffix}`, now, JSON.stringify({ subscription_plan_id: `plan_test_${suffix}`, subscription_id: `sub_rec${suffix}`, id: `pay_rec${suffix}`, status: "captured" })]);
      const paymentClient = await pool.connect();
      try {
        await persistImmutableBillingPaymentContext(paymentClient, {
          paymentId, organizationId: orgId, purpose: "PURCHASE", executionClass: "SYNTHETIC_ONLY",
          providerPaymentId: `pay_rec${suffix}`, providerSubscriptionId: `sub_rec${suffix}`,
          providerPlanId: `plan_test_${suffix}`, planPriceId: priceId,
          servicePeriodStart: now, servicePeriodEnd: new Date("2026-12-17T18:30:00.000Z"), source: "INTEGRATION_FIXTURE",
        });
      } finally { paymentClient.release(); }

      await pool.query(`UPDATE organization_subscriptions SET "planPriceId"=$2,"razorpaySubscriptionId"=$3,version=version+1 WHERE id=$1`,
        [subId, enterprisePriceId, `sub_enterprise_${suffix}`]);

      // Seed the job in POLICY_BLOCKED state (matching the real local recovery scenario)
      await pool.query(`
        INSERT INTO billing_invoice_reconciliation_jobs (id,"organizationId","paymentId",application,status,"attemptCount","lastErrorCode","createdAt","updatedAt")
        VALUES ($1,$2,$3,'BIDMI_CORE','POLICY_BLOCKED',1,'INVOICE_NUMBER_POLICY_PENDING',now(),now())
      `, [jobId, orgId, paymentId]);

      // Build the aligned localTestPolicy runtime configuration
      const localEnv = {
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
      } as NodeJS.ProcessEnv;
      const runtimeConfig = readBillingInvoiceRuntimeConfiguration(localEnv);
      assert.equal(runtimeConfig.enabled, true);
      assert.equal(runtimeConfig.policy.invoice.numberingPolicy, "LOCAL-SYNTHETIC-INVOICE-SERIES-ONLY");

      const reconRepo = new PostgresBillingInvoiceReconciliationRepository(pool);
      const issuer = new BillingInvoiceIssuanceService(
        new PostgresBillingInvoiceIssuanceRepository(pool),
        runtimeConfig.policy,
        (context) => new PostgresInvoiceJurisdictionResolver(pool).resolve(context),
        new PostgresInvoiceNumberAllocator(pool),
        new PdfKitBillingInvoiceRenderer(),
        new PrivateInvoiceDocumentStore(storageRoot),
        () => now,
      );
      const worker = new BillingInvoiceReconciliationWorker(reconRepo, issuer);

      // Requeue via the official reconciliation repository method
      const requeued = await reconRepo.requeuePolicyBlocked(jobId);
      assert.equal(requeued, true);

      const firstBatch = await worker.runOnce(10);
      assert.equal(firstBatch.claimed, 1);
      assert.equal(firstBatch.issued, 1);
      assert.equal(firstBatch.policyBlocked, 0);

      // Verify exactly 1 invoice issued with number BIDMI-LOCAL/2026/000027
      const invoices = await pool.query<{
        id: string; invoiceNumber: string; status: string; subtotalMinor: number; taxMinor: number;
        totalMinor: number; documentStorageKey: string; documentSha256: string;
      }>(`
        SELECT id,"invoiceNumber",status,"subtotalMinor","taxMinor","totalMinor","documentStorageKey","documentSha256"
        FROM billing_invoices WHERE "organizationId"=$1
      `, [orgId]);
      assert.equal(invoices.rowCount, 1);
      const inv = invoices.rows[0]!;
      assert.equal(inv.invoiceNumber, "BIDMI-LOCAL/2026/000027");
      assert.equal(inv.status, "ISSUED");
      assert.equal(inv.subtotalMinor, 2_000_000);
      assert.equal(inv.taxMinor, 360_000);
      assert.equal(inv.totalMinor, 2_360_000);

      // Verify PDF file integrity and contents
      const pdfBytes = await readFile(path.join(storageRoot, inv.documentStorageKey));
      assert.equal(pdfBytes.subarray(0, 4).toString("ascii"), "%PDF");
      assert.equal(createHash("sha256").update(pdfBytes).digest("hex"), inv.documentSha256);
      const pdfText = extractPdfText(pdfBytes);
      assert.ok(pdfText.includes("BIDMI-LOCAL/2026/000027"), "PDF must include allocated invoice number");
      assert.ok(pdfText.includes("2026-11-18 (IST)"), "PDF must format invoice date in Asia/Kolkata IST");
      assert.ok(pdfText.includes("INR 20,000.00"), "PDF must include ₹20,000 taxable base");
      assert.ok(pdfText.includes("INR 1,800.00"), "PDF must include CGST/SGST ₹1,800 each (₹3,600 total GST)");
      assert.ok(pdfText.includes("INR 23,600.00"), "PDF must include ₹23,600 total");
      assert.ok(pdfText.includes("TEST ENVIRONMENT / NOT A LEGAL TAX INVOICE"), "PDF must include synthetic test warning");

      // Idempotency check: re-issuing for the same payment returns ALREADY_ISSUED and creates no duplicate
      const replay = await issuer.issue(orgId, paymentId);
      assert.equal(replay.status, "ALREADY_ISSUED");
      assert.equal(replay.invoiceNumber, "BIDMI-LOCAL/2026/000027");
      const countAfter = await pool.query(`SELECT count(*)::int AS c FROM billing_invoices WHERE "organizationId"=$1`, [orgId]);
      assert.equal(countAfter.rows[0]?.c, 1);

      const basicReplay = await issuer.issue(orgId, basicPaymentId);
      assert.equal(basicReplay.status, "ISSUED");
      assert.equal(basicReplay.invoiceNumber, "BIDMI-LOCAL/2026/000028");
      const basicInvoice = await pool.query<{ billingSnapshot: Record<string, any>; totalMinor: number }>(
        `SELECT "billingSnapshot","totalMinor" FROM billing_invoices WHERE "organizationId"=$1 AND "paymentId"=$2`, [orgId, basicPaymentId]);
      assert.equal(basicInvoice.rowCount, 1);
      assert.equal(basicInvoice.rows[0]!.totalMinor, 1_180_000);
      assert.equal(basicInvoice.rows[0]!.billingSnapshot.subscription.planCode, `BASIC_${suffix}`);
      assert.equal(basicInvoice.rows[0]!.billingSnapshot.subscription.providerSubscriptionId, `sub_basic_${suffix}`);
      assert.equal(basicInvoice.rows[0]!.billingSnapshot.paymentContext.purpose, "PURCHASE");
      assert.equal((await issuer.issue(orgId, basicPaymentId)).status, "ALREADY_ISSUED");
      assert.equal((await pool.query(`SELECT count(*)::int AS c FROM billing_invoices WHERE "organizationId"=$1`, [orgId])).rows[0]?.c, 2);

      const invoiceRepository = new PostgresBillingInvoiceIssuanceRepository(pool);
      assert.equal(await invoiceRepository.findVerifiedPayment(randomUUID(), basicPaymentId), null, "another organization cannot resolve this payment");

      const missingContextPaymentId = randomUUID();
      await pool.query(`INSERT INTO payment_transactions (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,$5,1180000,'INR','SUCCEEDED',$6,$6,$7::jsonb,now(),now())`,
      [missingContextPaymentId, orgId, subId, `missing-context-${suffix}`, `pay_missing_context_${suffix}`, now,
        JSON.stringify({ id: `pay_missing_context_${suffix}`, subscription_id: `sub_basic_${suffix}`, subscription_plan_id: `plan_basic_${suffix}`, status: "captured" })]);
      await assert.rejects(invoiceRepository.findVerifiedPayment(orgId, missingContextPaymentId), /HISTORICAL_PAYMENT_CONTEXT_PENDING/);

      const incorrectAmountPaymentId = randomUUID();
      await pool.query(`INSERT INTO payment_transactions (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,$5,1180001,'INR','SUCCEEDED',$6,$6,$7::jsonb,now(),now())`,
      [incorrectAmountPaymentId, orgId, subId, `wrong-amount-${suffix}`, `pay_wrong_amount_${suffix}`, now,
        JSON.stringify({ id: `pay_wrong_amount_${suffix}`, subscription_id: `sub_basic_${suffix}`, subscription_plan_id: `plan_basic_${suffix}`, status: "captured" })]);
      const incorrectAmountClient = await pool.connect();
      try {
        await assert.rejects(persistImmutableBillingPaymentContext(incorrectAmountClient, {
          paymentId: incorrectAmountPaymentId, organizationId: orgId, purpose: "PURCHASE", executionClass: "SYNTHETIC_ONLY",
          providerPaymentId: `pay_wrong_amount_${suffix}`, providerSubscriptionId: `sub_basic_${suffix}`,
          providerPlanId: `plan_basic_${suffix}`, planPriceId: basicPriceId,
          servicePeriodStart: new Date("2026-10-18T18:30:00.000Z"), servicePeriodEnd: new Date("2026-11-17T18:30:00.000Z"), source: "INTEGRATION_FIXTURE",
        }), /PAYMENT_CONTEXT_AMOUNT_PRICE_MISMATCH/);
      } finally { incorrectAmountClient.release(); }

      await pool.query(`UPDATE billing_tax_jurisdiction_policies SET "isApproved"=false WHERE "organizationId"=$1`, [orgId]);
      const noTaxPaymentId = randomUUID();
      await pool.query(`INSERT INTO payment_transactions (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,$5,1180000,'INR','SUCCEEDED',$6,$6,$7::jsonb,now(),now())`,
      [noTaxPaymentId, orgId, subId, `no-tax-${suffix}`, `pay_no_tax_${suffix}`, now,
        JSON.stringify({ id: `pay_no_tax_${suffix}`, subscription_id: `sub_basic_${suffix}`, subscription_plan_id: `plan_basic_${suffix}`, status: "captured" })]);
      const noTaxClient = await pool.connect();
      try {
        await persistImmutableBillingPaymentContext(noTaxClient, {
          paymentId: noTaxPaymentId, organizationId: orgId, purpose: "RENEWAL", executionClass: "SYNTHETIC_ONLY",
          providerPaymentId: `pay_no_tax_${suffix}`, providerSubscriptionId: `sub_basic_${suffix}`,
          providerPlanId: `plan_basic_${suffix}`, planPriceId: basicPriceId,
          servicePeriodStart: now, servicePeriodEnd: new Date("2026-12-18T10:00:00.000Z"), source: "INTEGRATION_FIXTURE",
        });
      } finally { noTaxClient.release(); }
      await assert.rejects(issuer.issue(orgId, noTaxPaymentId), /TAX_JURISDICTION_POLICY_PENDING/);
      assert.equal((await pool.query(`SELECT count(*)::int AS c FROM billing_invoices WHERE "organizationId"=$1`, [orgId])).rows[0]?.c, 2,
        "missing tax approval remains blocked and does not create an invoice draft");
    } finally {
      await rm(storageRoot, { recursive: true, force: true });
    }
  },
);
