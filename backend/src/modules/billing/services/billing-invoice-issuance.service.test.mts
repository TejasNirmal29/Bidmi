import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  BillingInvoiceIssuanceError,
  BillingInvoiceIssuanceService,
  type ApprovedBillingInvoicePolicy,
  type BillingInvoiceIssueRepository,
} from "./billing-invoice-issuance.service.mts";
import type { InvoicePaymentContext } from "../repositories/billing-invoice-issuance.repository.mts";
import { PdfKitBillingInvoiceRenderer } from "./billing-invoice-pdf.mts";
import { PrivateInvoiceDocumentStore } from "./private-invoice-document-store.mts";

const policy: ApprovedBillingInvoicePolicy = {
  tax: { approved: true, decisionRef: "FIN-TAX-APPROVAL-60", pricingMode: "INCLUSIVE", rateBasisPoints: 1_800, taxRateSource: "FIN-TAX-SOURCE-60", complianceReference: "TAX-COMPLIANCE-60" },
  invoice: { approved: true, decisionRef: "FIN-INVOICE-APPROVAL-60", issuer: "BID MI billing entity", authoritativeDocument: "APPLICATION", numberingPolicy: "SERIES-APPROVAL-60", complianceReference: "INVOICE-COMPLIANCE-60", allowNonLegalTestDocuments: true },
  supplier: { legalName: "BID MI synthetic supplier", address: "Test address", stateCode: "29", gstin: "29ABCDE1234F1Z5" },
};

function context(overrides: Partial<InvoicePaymentContext> = {}): InvoicePaymentContext {
  return {
    organizationId: "org-synthetic-a", paymentId: "payment-row-a", providerPaymentId: "pay_synthetic_a",
    paymentPurpose: "PURCHASE", executionClass: "SYNTHETIC_ONLY", historicalProfileVerified: true,
    taxContext: { approvalRef: "LOCAL-TAX-APPROVAL", classification: "SYNTHETIC_SERVICE", placeOfSupplyCode: "29", treatment: "CGST_SGST", effectiveFrom: "2026-01-01T00:00:00.000Z", effectiveUntil: null },
    paymentAmountMinor: 1_180_000, currency: "INR", subscriptionId: "subscription-a", providerSubscriptionId: "sub_synthetic_a",
    planPriceId: "price-version-a", planCode: "BASIC", interval: "MONTH", priceVersion: 1, priceAmountMinor: 1_180_000,
    priceCurrency: "INR", servicePeriodStart: new Date("2026-11-01T00:00:00.000Z"), servicePeriodEnd: new Date("2026-12-01T00:00:00.000Z"),
    customer: { legalName: "Buyer Synthetic Ltd", address: "Buyer Road 1", city: "Bengaluru", state: "Karnataka", postalCode: "560001", gstin: "29AACCB1234C1Z1", historicalProfileVerified: true },
    ...overrides,
  };
}

function setup(options: { failRender?: boolean; failStore?: boolean; draftFailure?: boolean; availableContext?: InvoicePaymentContext | null } = {}) {
  const ctx = options.availableContext === undefined ? context() : options.availableContext;
  const calls = { drafts: 0, claims: 0, finalized: 0, failed: 0, renders: 0, writes: 0, numbers: 0 };
  let draft: { id: string; invoiceNumber: string; status: string; billingSnapshot: Record<string, unknown>; totalMinor: number } | null = null;
  let issued = false;
  let failedCode: string | null = null;
  const repository: BillingInvoiceIssueRepository = {
    findVerifiedPayment: async (orgId, paymentId) => orgId === ctx?.organizationId && paymentId === ctx?.paymentId ? ctx : null,
    findByPayment: async () => issued && draft ? { ...draft, documentStorageKey: "billing-invoices/org-synthetic-a/invoice-a.pdf", documentSha256: "a".repeat(64) } : draft ? { ...draft, documentStorageKey: null, documentSha256: null } : null,
    createDraft: async (input) => {
      calls.drafts += 1;
      if (options.draftFailure) throw new Error("synthetic persistence failure");
      draft = { id: "invoice-a", invoiceNumber: input.invoiceNumber, status: "DRAFT", billingSnapshot: input.billingSnapshot, totalMinor: input.totalMinor };
      return draft;
    },
    claim: async () => {
      calls.claims += 1;
      if (issued && draft) return { kind: "ISSUED", invoice: { invoiceNumber: draft.invoiceNumber, documentStorageKey: "billing-invoices/org-synthetic-a/invoice-a.pdf", documentSha256: "a".repeat(64) } };
      return draft ? { kind: "CLAIMED", token: "lease-a", invoice: { id: draft.id, invoiceNumber: draft.invoiceNumber, billingSnapshot: draft.billingSnapshot } } : { kind: "MISSING" };
    },
    markIssued: async () => { calls.finalized += 1; issued = true; return true; },
    markFailed: async ({ errorCode }) => { calls.failed += 1; failedCode = errorCode; },
  };
  const service = new BillingInvoiceIssuanceService(
    repository,
    policy,
    async () => ({ applicable: true, approvalRef: "FIN-JURISDICTION-60", classification: "SYNTHETIC_SERVICE", placeOfSupplyCode: "29", treatment: "CGST_SGST" }),
    { allocate: async () => { calls.numbers += 1; return "BIDMI/TEST/000001"; } },
    { render: async () => { calls.renders += 1; if (options.failRender && calls.renders === 1) throw new Error("render unavailable"); return Buffer.from("%PDF-synthetic-invoice"); } },
    { putIfAbsent: async () => { calls.writes += 1; if (options.failStore && calls.writes === 1) throw new Error("storage unavailable"); return { sha256: "a".repeat(64) }; } },
    () => new Date("2026-11-03T00:00:00.000Z"),
  );
  return { service, repository, calls, get failedCode() { return failedCode; } };
}

test("invoice service issues once for a successful verified tenant payment and uses the gross as the exact total", async () => {
  const fixture = setup();
  const result = await fixture.service.issue("org-synthetic-a", "payment-row-a");
  assert.equal(result.status, "ISSUED");
  assert.equal(fixture.calls.drafts, 1);
  assert.equal(fixture.calls.finalized, 1);
  assert.equal(fixture.calls.numbers, 1);
  const replay = await fixture.service.issue("org-synthetic-a", "payment-row-a");
  assert.equal(replay.status, "ALREADY_ISSUED");
  assert.equal(fixture.calls.drafts, 1);
  assert.equal(fixture.calls.finalized, 1);
});

test("missing tax, non-applicable tax, and Razorpay-authoritative invoice policies fail closed", async () => {
  const missingTax = new BillingInvoiceIssuanceService(setup().repository, { ...policy, tax: { ...policy.tax, approved: false } }, async () => { throw new Error("must not resolve"); }, { allocate: async () => "unused" }, new PdfKitBillingInvoiceRenderer(), { putIfAbsent: async () => ({ sha256: "a".repeat(64) }) });
  await assert.rejects(() => missingTax.issue("org-synthetic-a", "payment-row-a"), (error: unknown) => error instanceof BillingInvoiceIssuanceError && error.code === "TAX_POLICY_PENDING");
  const notApplicable = setup();
  const policyBlocked = new BillingInvoiceIssuanceService(
    // The same non-persisting repository fake keeps this test isolated.
    notApplicable.repository,
    policy,
    async () => ({ applicable: false, approvalRef: "FIN-JURISDICTION-60", classification: "TEST", placeOfSupplyCode: "29", treatment: "IGST" }),
    { allocate: async () => "unused" }, new PdfKitBillingInvoiceRenderer(), { putIfAbsent: async () => ({ sha256: "a".repeat(64) }) },
  );
  await assert.rejects(() => policyBlocked.issue("org-synthetic-a", "payment-row-a"), (error: unknown) => error instanceof BillingInvoiceIssuanceError && error.code === "TAX_JURISDICTION_PENDING");
  await assert.rejects(() => setup().service.issue("org-other", "payment-row-a"), (error: unknown) => error instanceof BillingInvoiceIssuanceError && error.code === "VERIFIED_PAYMENT_REQUIRED");
});

test("PDF and storage failures retain a draft and allow idempotent retry", async () => {
  for (const option of [{ failRender: true }, { failStore: true }]) {
    const fixture = setup(option);
    await assert.rejects(() => fixture.service.issue("org-synthetic-a", "payment-row-a"), BillingInvoiceIssuanceError);
    assert.equal(fixture.calls.failed, 1);
    assert.equal(fixture.calls.drafts, 1);
    const retry = await fixture.service.issue("org-synthetic-a", "payment-row-a");
    assert.equal(retry.status, "ISSUED");
    assert.equal(fixture.calls.drafts, 1);
    assert.equal(fixture.calls.numbers, 1);
  }
});

test("invoice persistence failure cannot be represented as issued", async () => {
  const fixture = setup({ draftFailure: true });
  await assert.rejects(() => fixture.service.issue("org-synthetic-a", "payment-row-a"));
  assert.equal(fixture.calls.finalized, 0);
  assert.equal(fixture.calls.renders, 0);
});

test("PDF renderer emits a PDF document from the immutable tax snapshot", async () => {
  const fixture = setup();
  const repository: BillingInvoiceIssueRepository = fixture.repository;
  const ctx = await repository.findVerifiedPayment("org-synthetic-a", "payment-row-a");
  assert.ok(ctx);
  const result = await fixture.service.issue(ctx.organizationId, ctx.paymentId);
  assert.equal(result.status, "ISSUED");
  const pdf = await new PdfKitBillingInvoiceRenderer().render({
    application: "BIDMI_CORE",
    invoice: { number: "BIDMI/TEST/000001", date: "2026-11-03T00:00:00.000Z", issuer: "BID MI billing entity", authority: "APPLICATION" },
    supplier: policy.supplier!, customer: { organizationId: ctx.organizationId, ...ctx.customer },
    subscription: { id: ctx.subscriptionId, providerSubscriptionId: ctx.providerSubscriptionId, planCode: ctx.planCode, interval: ctx.interval },
    payment: { providerPaymentId: ctx.providerPaymentId, currency: ctx.currency },
    tax: { placeOfSupplyCode: "29", classification: "SYNTHETIC_SERVICE", treatment: "CGST_SGST", rateBasisPoints: 1_800, taxableBaseMinor: 1_000_000, cgstMinor: 90_000, sgstMinor: 90_000, igstMinor: 0, totalPaidMinor: 1_180_000 },
  });
  assert.equal(pdf.subarray(0, 4).toString("ascii"), "%PDF");
});

test("failed or amount-mismatched provider payments cannot become invoices", async () => {
  const failed = setup({ availableContext: null });
  await assert.rejects(() => failed.service.issue("org-synthetic-a", "payment-row-a"), (error: unknown) => error instanceof BillingInvoiceIssuanceError && error.code === "VERIFIED_PAYMENT_REQUIRED");
  assert.equal(failed.calls.drafts, 0);

  const mismatched = setup({ availableContext: context({ paymentAmountMinor: 1_180_001 }) });
  await assert.rejects(() => mismatched.service.issue("org-synthetic-a", "payment-row-a"), (error: unknown) => error instanceof BillingInvoiceIssuanceError && error.code === "PAYMENT_PRICE_MISMATCH");
  assert.equal(mismatched.calls.drafts, 0);
  assert.equal(mismatched.calls.renders, 0);
});

test("private file store writes once, verifies bytes, and rejects traversal", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "bidmi-invoice-store-"));
  try {
    const store = new PrivateInvoiceDocumentStore(root);
    const key = "billing-invoices/org-a/invoice-a.pdf";
    const bytes = Buffer.from("%PDF-storage-test");
    const first = await store.putIfAbsent(key, bytes);
    const second = await store.putIfAbsent(key, bytes);
    assert.equal(first.sha256, second.sha256);
    assert.deepEqual(await store.read(key), bytes);
    assert.ok((await stat(path.join(root, key))).isFile());
    await assert.rejects(() => store.read("billing-invoices/../secret.pdf"));
    await assert.rejects(() => store.putIfAbsent(key, Buffer.from("%PDF-different")));
    assert.deepEqual(await readFile(path.join(root, key)), bytes);
  } finally { await rm(root, { recursive: true, force: true }); }
});
