import assert from "node:assert/strict";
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
