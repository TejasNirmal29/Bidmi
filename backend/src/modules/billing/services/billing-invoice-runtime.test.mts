import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { readBillingInvoiceRuntimeConfiguration } from "./billing-invoice-runtime.mts";

const approvedEnv = {
  BILLING_INVOICE_INTEGRATION_ENABLED: "true",
  BILLING_INVOICE_TAX_APPROVED: "true",
  BILLING_INVOICE_PRICING_MODE: "INCLUSIVE",
  BILLING_INVOICE_TAX_APPROVAL_REF: "FIN-TAX-TEST",
  BILLING_INVOICE_TAX_RATE_BPS: "1800",
  BILLING_INVOICE_TAX_RATE_SOURCE: "TAX-SOURCE-TEST",
  BILLING_INVOICE_TAX_COMPLIANCE_REF: "TAX-COMPLIANCE-TEST",
  BILLING_INVOICE_APPROVED: "true",
  BILLING_INVOICE_APPROVAL_REF: "FIN-INVOICE-TEST",
  BILLING_INVOICE_ISSUER_LEGAL_NAME: "Synthetic issuer for tests",
  BILLING_INVOICE_NUMBERING_APPROVAL_REF: "FIN-SERIES-TEST",
  BILLING_INVOICE_COMPLIANCE_REF: "INVOICE-COMPLIANCE-TEST",
  BILLING_INVOICE_EINVOICING_APPROVED: "true",
  BILLING_INVOICE_EINVOICING_APPLICABILITY: "NOT_REQUIRED",
  BILLING_INVOICE_EINVOICING_APPROVAL_REF: "FIN-EINVOICE-TEST",
  BILLING_INVOICE_IRN_REQUIRED: "false",
  BILLING_INVOICE_SIGNED_QR_REQUIRED: "false",
  BILLING_INVOICE_AUTHORITATIVE_DOCUMENT: "APPLICATION",
  BILLING_INVOICE_SUPPLIER_APPROVED: "true",
  BILLING_INVOICE_SUPPLIER_LEGAL_NAME: "Synthetic supplier",
  BILLING_INVOICE_SUPPLIER_ADDRESS: "Test address",
  BILLING_INVOICE_SUPPLIER_STATE_CODE: "29",
  BILLING_INVOICE_SUPPLIER_GSTIN: "29ABCDE1234F1Z5",
  BILLING_INVOICE_STORAGE_DIR: "C:/private-test-invoices",
} as NodeJS.ProcessEnv;

test("invoice runtime remains disabled and reports missing approvals by default", () => {
  const config = readBillingInvoiceRuntimeConfiguration({} as NodeJS.ProcessEnv);
  assert.equal(config.enabled, false);
  assert.ok(config.blockers.includes("BILLING_INVOICE_INTEGRATION_ENABLED must be true"));
  assert.ok(config.blockers.some((blocker) => blocker.includes("BILLING_INVOICE_TAX_APPROVED")));
  assert.equal(JSON.stringify(config).includes("SECRET"), false);
});

test("invoice runtime enables only with explicit tax, issuer, supplier and storage configuration", () => {
  const config = readBillingInvoiceRuntimeConfiguration(approvedEnv);
  assert.equal(config.enabled, true);
  assert.deepEqual(config.blockers, []);
  assert.equal(config.policy.tax.rateBasisPoints, 1_800);
  assert.equal(config.policy.invoice.authoritativeDocument, "APPLICATION");
  assert.equal(config.storageDirectory, "C:/private-test-invoices");
});

test("draft GST, non-inclusive amounts, or a different rate keep the integration disabled", () => {
  for (const patch of [
    { BILLING_INVOICE_TAX_APPROVED: "false" },
    { BILLING_INVOICE_PRICING_MODE: "EXCLUSIVE" },
    { BILLING_INVOICE_TAX_RATE_BPS: "900" },
    { BILLING_INVOICE_APPROVED: "false" },
    { BILLING_INVOICE_AUTHORITATIVE_DOCUMENT: "RAZORPAY" },
  ]) {
    const config = readBillingInvoiceRuntimeConfiguration({ ...approvedEnv, ...patch } as NodeJS.ProcessEnv);
    assert.equal(config.enabled, false);
    assert.ok(config.blockers.length > 0);
  }
});

test("required e-invoicing or missing Finance e-invoice approval blocks legal issuance", () => {
  const required = readBillingInvoiceRuntimeConfiguration({
    ...approvedEnv,
    BILLING_INVOICE_EINVOICING_APPLICABILITY: "REQUIRED",
  } as NodeJS.ProcessEnv);
  assert.equal(required.enabled, false);
  assert.ok(required.blockers.some((blocker) => blocker.includes("Required IRP e-invoice")));

  const unapproved = readBillingInvoiceRuntimeConfiguration({
    ...approvedEnv,
    BILLING_INVOICE_EINVOICING_APPROVED: "false",
  } as NodeJS.ProcessEnv);
  assert.equal(unapproved.enabled, false);
  assert.ok(unapproved.blockers.some((blocker) => blocker.includes("Finance must approve e-invoicing applicability")));
});

test("synthetic invoice policy enables only the marked local Razorpay Test Mode sandbox", () => {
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
  const config = readBillingInvoiceRuntimeConfiguration(localEnv);
  assert.equal(config.enabled, true);
  assert.deepEqual(config.blockers, []);
  assert.equal(config.policy.invoice.decisionRef, "LOCAL_TEST_ONLY_SYNTHETIC_INVOICE_FIXTURE");
  assert.equal(config.policy.invoice.numberingPolicy, "LOCAL-SYNTHETIC-INVOICE-SERIES-ONLY");
  assert.equal(config.policy.tax.decisionRef, "LOCAL_TEST_ONLY_SYNTHETIC_TAX_FIXTURE");
  assert.equal(config.policy.supplier?.legalName, "Synthetic BID MI Local Test Supplier");

  const unmarked = readBillingInvoiceRuntimeConfiguration({ ...localEnv, BIDMI_LOCAL_TEST_INVOICE_POLICY: undefined } as NodeJS.ProcessEnv);
  assert.equal(unmarked.enabled, false);
  const wrongDatabase = readBillingInvoiceRuntimeConfiguration({ ...localEnv, DATABASE_URL: "postgresql://user@database.example/bidmi_test_localbilling" } as NodeJS.ProcessEnv);
  assert.equal(wrongDatabase.enabled, false);
});
