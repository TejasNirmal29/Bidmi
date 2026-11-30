import assert from "node:assert/strict";
import test from "node:test";
import zlib from "node:zlib";
import { PdfKitBillingInvoiceRenderer } from "./billing-invoice-pdf.mts";
import { PostgresInvoiceNumberAllocator } from "../repositories/billing-invoice-policy.repository.mts";

function extractPdfText(pdfBuffer: Buffer): string {
  const rawString = pdfBuffer.toString("latin1");
  const matches = [...rawString.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)];
  let extracted = "";
  for (const match of matches) {
    try {
      const decompressed = zlib.inflateSync(Buffer.from(match[1], "latin1")).toString("utf8");
      // Extract hex strings between < and >
      const hexMatches = decompressed.matchAll(/<([0-9a-fA-F]+)>/g);
      for (const h of hexMatches) {
        extracted += Buffer.from(h[1], "hex").toString("utf8");
      }
      extracted += " " + decompressed;
    } catch {
      // Uncompressed stream or other filter
      extracted += " " + match[1];
    }
  }
  return extracted;
}

const sampleSnapshot = {
  application: "BIDMI_CORE",
  invoice: {
    number: "BIDMI-TEST/2026/01",
    date: "2026-11-17T20:30:00.000Z", // 20:30 UTC is 02:00 AM on 18 Nov 2026 in IST (+05:30)
    issuer: "BID MI billing entity",
    authority: "APPLICATION",
    testMode: true,
  },
  supplier: {
    legalName: "BID MI Technologies Private Limited",
    address: "Outer Ring Road, Bengaluru",
    stateCode: "29",
    gstin: "29ABCDE1234F1Z5",
  },
  customer: {
    organizationId: "org-ist-test-1",
    legalName: "Buyer Enterprise Ltd",
    address: "MG Road, Pune",
    city: "Pune",
    state: "Maharashtra",
    postalCode: "411001",
    gstin: "27AACCB1234C1Z1",
  },
  subscription: {
    id: "sub-ist-test-1",
    providerSubscriptionId: "sub_provider_123",
    planCode: "BUSINESS",
    interval: "MONTH",
  },
  payment: {
    providerPaymentId: "pay_provider_456",
    currency: "INR",
  },
  tax: {
    placeOfSupplyCode: "27",
    classification: "FINANCE_APPROVED_CLASSIFICATION_TEST",
    treatment: "IGST",
    rateBasisPoints: 1_800,
    taxableBaseMinor: 2_000_000,
    cgstMinor: 0,
    sgstMinor: 0,
    igstMinor: 360_000,
    totalPaidMinor: 2_360_000,
  },
};

test("PdfKitBillingInvoiceRenderer formats invoice date in IST (Asia/Kolkata) across UTC midnight", async () => {
  const renderer = new PdfKitBillingInvoiceRenderer();
  const pdfBuffer = await renderer.render(sampleSnapshot);

  assert.ok(pdfBuffer instanceof Buffer);
  assert.equal(pdfBuffer.subarray(0, 4).toString("ascii"), "%PDF");
  assert.ok(pdfBuffer.length > 1000);

  const decodedContent = extractPdfText(pdfBuffer);

  // In IST, 2026-11-17T20:30:00.000Z must be 2026-11-18 (IST)
  assert.ok(
    decodedContent.includes("2026-11-18"),
    "Invoice PDF should reflect the IST date (2026-11-18) rather than UTC date (2026-11-17)",
  );
  assert.ok(decodedContent.includes("FINANCE_APPROVED_CLASSIFICATION_TEST"), "Invoice PDF must use the approved immutable snapshot classification");
  assert.equal(decodedContent.includes("998313"), false, "The renderer must not impose one universal SAC classification");
  // Verify test mode warning is present in test mode
  assert.ok(
    decodedContent.includes("TEST ENVIRONMENT") || decodedContent.includes("NOT A LEGAL TAX INVOICE"),
    "Test invoice must include clear test environment indicator",
  );
  // Verify upgraded professional A4 template fields
  assert.ok(decodedContent.includes("BID MI"), "PDF must include BID MI branding");
  assert.ok(decodedContent.includes("sub_provider_123"), "PDF must include Razorpay subscription ID");
  assert.ok(decodedContent.includes("pay_provider_456"), "PDF must include Razorpay payment ID");
  assert.ok(decodedContent.includes("INR 20,000.00"), "PDF must include taxable value");
  assert.ok(decodedContent.includes("INR 3,600.00"), "PDF must include IGST amount");
  assert.ok(decodedContent.includes("INR 23,600.00"), "PDF must include total paid");
  assert.ok(decodedContent.includes("separate taxable sale"), "PDF must include single-sale accounting disclosure");
});

test("PdfKitBillingInvoiceRenderer includes service period, Razorpay invoice reference, and CGST/SGST breakdown for future invoices", async () => {
  const renderer = new PdfKitBillingInvoiceRenderer();
  const futureSnapshot = {
    ...sampleSnapshot,
    invoice: {
      ...sampleSnapshot.invoice,
      number: "BIDMI-LOCAL/2026/000028",
      providerInvoiceId: "inv_FutureRef1234",
    },
    subscription: {
      ...sampleSnapshot.subscription,
      planName: "Enterprise",
      planCode: "ENTERPRISE",
      interval: "YEAR",
      currentPeriodStart: "2026-11-18T09:55:32.000Z",
      currentPeriodEnd: "2027-11-18T09:55:32.000Z",
    },
    payment: {
      providerPaymentId: "pay_FutureRef5678",
      providerInvoiceId: "inv_FutureRef1234",
      status: "SUCCEEDED",
      currency: "INR",
    },
    tax: {
      placeOfSupplyCode: "29",
      classification: "SYNTHETIC_SERVICE",
      treatment: "CGST_SGST",
      rateBasisPoints: 1_800,
      taxableBaseMinor: 36_000_000,
      cgstMinor: 3_240_000,
      sgstMinor: 3_240_000,
      igstMinor: 0,
      totalPaidMinor: 42_480_000,
    },
  };
  const pdfBuffer = await renderer.render(futureSnapshot);
  assert.equal(pdfBuffer.subarray(0, 4).toString("ascii"), "%PDF");
  const decodedContent = extractPdfText(pdfBuffer);
  assert.ok(decodedContent.includes("BIDMI-LOCAL/2026/000028"));
  assert.ok(decodedContent.includes("BID MI Enterprise (Annual Subscription)"));
  assert.ok(decodedContent.includes("Annual"));
  assert.ok(decodedContent.includes("inv_FutureRef1234"));
  assert.ok(decodedContent.includes("2026-11-18 (IST) to 2027-11-18 (IST)"));
  assert.ok(decodedContent.includes("INR 3,60,000.00"));
  assert.ok(decodedContent.includes("INR 32,400.00"));
  assert.ok(decodedContent.includes("INR 4,24,800.00"));
  assert.ok(decodedContent.includes("TEST ENVIRONMENT / NOT A LEGAL TAX INVOICE"));
  assert.equal(decodedContent.includes("998313"), false);
});

test("PostgresInvoiceNumberAllocator enforces CGST Rule 46(b) 16-character max length in live mode", async () => {
  const originalMode = process.env.BILLING_MODE;
  try {
    process.env.BILLING_MODE = "live";

    // Fake pool returning a 21-character invoice format (violates Rule 46(b))
    const fakePoolLong = {
      query: async () => ({
        rows: [
          {
            prefix: "BIDMI-LOCAL",
            numberFormat: "{prefix}/{fy}/{number}",
            allocated: "1",
          },
        ],
      }),
    };

    const allocatorLong = new PostgresInvoiceNumberAllocator(fakePoolLong as never);
    await assert.rejects(
      () =>
        allocatorLong.allocate({
          context: {} as never,
          issuedAt: new Date("2026-11-18T10:00:00Z"),
          approvedNumberingReference: "SERIES-REF-1",
        }),
      (err: Error) => {
        assert.ok(err.message.includes("INVOICE_NUMBER_EXCEEDS_LEGAL_LIMIT"));
        assert.ok(err.message.includes("16 characters"));
        return true;
      },
    );

    // Fake pool returning compliant 16-character format: BMI/26-27/000001 (16 chars)
    const fakePoolCompliant = {
      query: async () => ({
        rows: [
          {
            prefix: "BMI",
            numberFormat: "{prefix}/{fy}/{number}",
            allocated: "1",
          },
        ],
      }),
    };

    const allocatorCompliant = new PostgresInvoiceNumberAllocator(fakePoolCompliant as never);
    // BMI/26-27/000001 is exactly 16 characters.
    const allocated = await allocatorCompliant.allocate({
      context: {} as never,
      issuedAt: new Date("2026-11-18T10:00:00Z"),
      approvedNumberingReference: "SERIES-REF-2",
    });
    assert.equal(allocated, "BMI/26-27/000001");
    assert.equal(allocated.length, 16);
    assert.ok(allocated.length <= 16, `Length ${allocated.length} must be <= 16`);
  } finally {
    process.env.BILLING_MODE = originalMode;
  }
});

test("production invoice financial year rolls over at April 1 in Asia/Kolkata", async () => {
  const previousMode = process.env.BILLING_MODE;
  process.env.BILLING_MODE = "live";
  try {
    const allocator = new PostgresInvoiceNumberAllocator({
      query: async () => ({ rows: [{ prefix: "BMI", numberFormat: "{prefix}/{fy}/{number}", allocated: "1" }] }),
    } as never);
    const input = { context: {} as never, approvedNumberingReference: "FIN-APPROVED-SERIES" };
    assert.equal(await allocator.allocate({ ...input, issuedAt: new Date("2027-03-31T18:29:00.000Z") }), "BMI/26-27/000001");
    assert.equal(await allocator.allocate({ ...input, issuedAt: new Date("2027-03-31T18:30:00.000Z") }), "BMI/27-28/000001");
  } finally {
    if (previousMode === undefined) delete process.env.BILLING_MODE; else process.env.BILLING_MODE = previousMode;
  }
});
