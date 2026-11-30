import type { Pool } from "pg";
import path from "node:path";
import type { ApprovedBillingInvoicePolicy } from "./billing-invoice-issuance.service.mts";
import { BillingInvoiceIssuanceService } from "./billing-invoice-issuance.service.mts";
import { PdfKitBillingInvoiceRenderer } from "./billing-invoice-pdf.mts";
import { PrivateInvoiceDocumentStore } from "./private-invoice-document-store.mts";
import { PostgresBillingInvoiceIssuanceRepository } from "../repositories/billing-invoice-issuance.repository.mts";
import { PostgresInvoiceJurisdictionResolver, PostgresInvoiceNumberAllocator } from "../repositories/billing-invoice-policy.repository.mts";
import { isLocalTestSandbox } from "../domain/test-sandbox-policy.mts";

export interface BillingInvoiceRuntimeConfiguration {
  enabled: boolean;
  blockers: string[];
  policy: ApprovedBillingInvoicePolicy;
  storageDirectory?: string;
}

function envText(env: NodeJS.ProcessEnv, key: string): string | null {
  const value = env[key]?.trim();
  return value || null;
}

function positiveInteger(value: string | null): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function readBillingInvoiceRuntimeConfiguration(env: NodeJS.ProcessEnv = process.env): BillingInvoiceRuntimeConfiguration {
  // The disposable local Test Mode sandbox may issue synthetic PDFs to verify
  // reconciliation. This path is intentionally separate from Finance approval
  // configuration and cannot be used by development, staging, or live billing.
  const localTestPolicy = env.BIDMI_LOCAL_TEST_INVOICE_POLICY === "BIDMI_LOCAL_TEST_INVOICE_POLICY_V1" &&
    env.NODE_ENV === "test" && env.BILLING_MODE === "test" && env.HOST === "127.0.0.1" &&
    env.BILLING_CONTROL_ENVIRONMENT === "local-billing-test-synthetic" &&
    env.BIDMI_TEST_TARGET_KIND === "DISPOSABLE_POSTGRES_CLUSTER" &&
    env.BIDMI_TEST_EXPECTED_DATABASE === "bidmi_test_localbilling" &&
    /^\d{8,}$/.test(env.BIDMI_TEST_EXPECTED_SYSTEM_ID ?? "") && isLocalTestSandbox(env);
  if (localTestPolicy) {
    const storageDirectory = envText(env, "BILLING_INVOICE_STORAGE_DIR");
    const databaseUrl = (() => { try { return new URL(env.DATABASE_URL ?? ""); } catch { return null; } })();
    const isolatedDatabase = databaseUrl && ["127.0.0.1", "localhost", "::1"].includes(databaseUrl.hostname) &&
      databaseUrl.pathname.slice(1) === "bidmi_test_localbilling" && databaseUrl.port === env.BIDMI_TEST_EXPECTED_PORT &&
      decodeURIComponent(databaseUrl.username) === env.BIDMI_TEST_EXPECTED_USER;
    // The backend is bundled into dist/index.mjs for runtime execution, so
    // import.meta.url points at dist rather than this source module. The local
    // test launcher runs with backend as cwd; resolve from that stable root.
    const expectedStorageDirectory = path.resolve(process.cwd(), "../.phase14-local/local-billing-test/invoice-files");
    if (storageDirectory && path.resolve(storageDirectory) === expectedStorageDirectory && isolatedDatabase) {
      return {
        enabled: true,
        blockers: [],
        policy: {
          tax: { approved: true, decisionRef: "LOCAL_TEST_ONLY_SYNTHETIC_TAX_FIXTURE", pricingMode: "INCLUSIVE", rateBasisPoints: 1_800, taxRateSource: "LOCAL_TEST_ONLY", complianceReference: "LOCAL_TEST_ONLY" },
          invoice: { approved: true, decisionRef: "LOCAL_TEST_ONLY_SYNTHETIC_INVOICE_FIXTURE", issuer: "Synthetic BID MI Local Test Issuer", authoritativeDocument: "APPLICATION", numberingPolicy: "LOCAL-SYNTHETIC-INVOICE-SERIES-ONLY", complianceReference: "LOCAL_TEST_ONLY_NOT_LEGAL", allowNonLegalTestDocuments: true },
          supplier: { legalName: "Synthetic BID MI Local Test Supplier", address: "1 Synthetic Test Street, Bengaluru, Karnataka 560001", stateCode: "29", gstin: "29ABCDE1234F1Z5" },
        },
        storageDirectory,
      };
    }
  }
  const blockers: string[] = [];
  if (env.BILLING_INVOICE_INTEGRATION_ENABLED !== "true") blockers.push("BILLING_INVOICE_INTEGRATION_ENABLED must be true");
  if (env.BILLING_INVOICE_TAX_APPROVED !== "true") blockers.push("Finance must approve subscription tax policy (BILLING_INVOICE_TAX_APPROVED)");
  if (env.BILLING_INVOICE_PRICING_MODE !== "INCLUSIVE") blockers.push("BILLING_INVOICE_PRICING_MODE must be approved as INCLUSIVE for the six gross provider amounts");
  const taxApprovalRef = envText(env, "BILLING_INVOICE_TAX_APPROVAL_REF");
  if (!taxApprovalRef) blockers.push("BILLING_INVOICE_TAX_APPROVAL_REF is missing");
  const rateBasisPoints = positiveInteger(envText(env, "BILLING_INVOICE_TAX_RATE_BPS"));
  if (!rateBasisPoints) blockers.push("BILLING_INVOICE_TAX_RATE_BPS is missing or invalid");
  else if (rateBasisPoints !== 1_800) blockers.push("The current six gross plan candidates require the explicitly approved 18% rate (1800 basis points)");
  const rateSource = envText(env, "BILLING_INVOICE_TAX_RATE_SOURCE");
  if (!rateSource) blockers.push("BILLING_INVOICE_TAX_RATE_SOURCE is missing");
  const taxComplianceRef = envText(env, "BILLING_INVOICE_TAX_COMPLIANCE_REF");
  if (!taxComplianceRef) blockers.push("BILLING_INVOICE_TAX_COMPLIANCE_REF is missing");
  if (env.BILLING_INVOICE_APPROVED !== "true") blockers.push("Finance must approve invoice issuer policy (BILLING_INVOICE_APPROVED)");
  const invoiceApprovalRef = envText(env, "BILLING_INVOICE_APPROVAL_REF");
  if (!invoiceApprovalRef) blockers.push("BILLING_INVOICE_APPROVAL_REF is missing");
  const issuer = envText(env, "BILLING_INVOICE_ISSUER_LEGAL_NAME");
  if (!issuer) blockers.push("BILLING_INVOICE_ISSUER_LEGAL_NAME is missing");
  const numberingRef = envText(env, "BILLING_INVOICE_NUMBERING_APPROVAL_REF");
  if (!numberingRef) blockers.push("BILLING_INVOICE_NUMBERING_APPROVAL_REF is missing");
  const invoiceComplianceRef = envText(env, "BILLING_INVOICE_COMPLIANCE_REF");
  if (!invoiceComplianceRef) blockers.push("BILLING_INVOICE_COMPLIANCE_REF is missing");
  if (env.BILLING_INVOICE_AUTHORITATIVE_DOCUMENT !== "APPLICATION") blockers.push("BILLING_INVOICE_AUTHORITATIVE_DOCUMENT must be explicitly approved as APPLICATION");
  if (env.BILLING_INVOICE_EINVOICING_APPROVED !== "true") blockers.push("Finance must approve e-invoicing applicability (BILLING_INVOICE_EINVOICING_APPROVED)");
  const eInvoiceApplicability = env.BILLING_INVOICE_EINVOICING_APPLICABILITY;
  if (eInvoiceApplicability !== "REQUIRED" && eInvoiceApplicability !== "NOT_REQUIRED") blockers.push("BILLING_INVOICE_EINVOICING_APPLICABILITY must be Finance-approved as REQUIRED or NOT_REQUIRED");
  if (!envText(env, "BILLING_INVOICE_EINVOICING_APPROVAL_REF")) blockers.push("BILLING_INVOICE_EINVOICING_APPROVAL_REF is missing");
  if (env.BILLING_INVOICE_IRN_REQUIRED !== "true" && env.BILLING_INVOICE_IRN_REQUIRED !== "false") blockers.push("BILLING_INVOICE_IRN_REQUIRED must be explicitly approved");
  if (env.BILLING_INVOICE_SIGNED_QR_REQUIRED !== "true" && env.BILLING_INVOICE_SIGNED_QR_REQUIRED !== "false") blockers.push("BILLING_INVOICE_SIGNED_QR_REQUIRED must be explicitly approved");
  if (eInvoiceApplicability === "REQUIRED" || env.BILLING_INVOICE_IRN_REQUIRED === "true" || env.BILLING_INVOICE_SIGNED_QR_REQUIRED === "true") {
    blockers.push("Required IRP e-invoice, IRN, or signed QR workflow is not implemented; legal invoice issuance is blocked");
  }
  if (env.BILLING_INVOICE_SUPPLIER_APPROVED !== "true") blockers.push("Supplier legal/tax identity approval is missing (BILLING_INVOICE_SUPPLIER_APPROVED)");
  const supplierLegalName = envText(env, "BILLING_INVOICE_SUPPLIER_LEGAL_NAME");
  const supplierAddress = envText(env, "BILLING_INVOICE_SUPPLIER_ADDRESS");
  const supplierStateCode = envText(env, "BILLING_INVOICE_SUPPLIER_STATE_CODE");
  const supplierGstin = envText(env, "BILLING_INVOICE_SUPPLIER_GSTIN");
  if (!supplierLegalName || !supplierAddress || !supplierStateCode || !supplierGstin) blockers.push("Supplier legal name, address, state code, and GSTIN are required");
  const storageDirectory = envText(env, "BILLING_INVOICE_STORAGE_DIR");
  if (!storageDirectory) blockers.push("BILLING_INVOICE_STORAGE_DIR must point to private durable storage");

  return {
    enabled: blockers.length === 0,
    blockers,
    policy: {
      tax: { approved: env.BILLING_INVOICE_TAX_APPROVED === "true", decisionRef: taxApprovalRef, pricingMode: env.BILLING_INVOICE_PRICING_MODE === "INCLUSIVE" ? "INCLUSIVE" : null, rateBasisPoints, taxRateSource: rateSource, complianceReference: taxComplianceRef },
      invoice: { approved: env.BILLING_INVOICE_APPROVED === "true", decisionRef: invoiceApprovalRef, issuer, authoritativeDocument: env.BILLING_INVOICE_AUTHORITATIVE_DOCUMENT === "APPLICATION" ? "APPLICATION" : null, numberingPolicy: numberingRef, complianceReference: invoiceComplianceRef },
      supplier: supplierLegalName && supplierAddress && supplierStateCode && supplierGstin ? { legalName: supplierLegalName, address: supplierAddress, stateCode: supplierStateCode, gstin: supplierGstin } : null,
    },
    storageDirectory: storageDirectory ?? undefined,
  };
}

export function createConfiguredBillingInvoiceIssuer(pool: Pool, config: BillingInvoiceRuntimeConfiguration): BillingInvoiceIssuanceService {
  return new BillingInvoiceIssuanceService(
    new PostgresBillingInvoiceIssuanceRepository(pool),
    config.policy,
    (context) => new PostgresInvoiceJurisdictionResolver(pool).resolve(context),
    new PostgresInvoiceNumberAllocator(pool),
    new PdfKitBillingInvoiceRenderer(),
    new PrivateInvoiceDocumentStore(config.storageDirectory ?? ""),
  );
}
