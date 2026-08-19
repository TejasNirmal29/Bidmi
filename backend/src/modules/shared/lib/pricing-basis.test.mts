import test from "node:test";
import assert from "node:assert/strict";

import {
  computeComparableCommercialAmount,
  computeLineTotals,
} from "./quotation-math.mts";
import { assertQuotationFinalizePayload } from "../../quotation/quotation-guards.mts";

test("computeComparableCommercialAmount supports all 4 pricing basis modes", () => {
  const quote = {
    subtotalAmount: 1000,
    grandTotal: 1230, // 1000 + GST(180) + Freight(50)
    lines: [{ freightAmount: 50 }],
  };

  assert.equal(
    computeComparableCommercialAmount(
      quote,
      "EX_GST_EXCLUDING_FREIGHT",
    ),
    1000,
  );
  assert.equal(computeComparableCommercialAmount(quote, "LANDED_COST"), 1050);
  assert.equal(
    computeComparableCommercialAmount(quote, "INCL_GST_EXCLUDING_FREIGHT"),
    1180,
  );
  assert.equal(
    computeComparableCommercialAmount(quote, "GRAND_TOTAL"),
    1230,
  );
});

test("unit price GST-inclusive conversion matches ex-GST totals", () => {
  const gstPercent = 18;
  const unitPriceInclGst = 118; // ex-gst 100 + gst 18
  const unitPriceExGst = unitPriceInclGst / (1 + gstPercent / 100);

  const totals = computeLineTotals([
    {
      rfqLineItemId: "l1",
      quantity: 1,
      unitPrice: unitPriceExGst,
      gstPercent,
      discountPercent: 0,
      freightAmount: 0,
      warrantyMonths: 12,
      lineRemarks: undefined,
      brandOffered: undefined,
    },
  ]);

  assert.equal(Number(totals.grand), 118);
  assert.equal(Number(totals.subtotal), 100);
  assert.equal(Number(totals.totalGst), 18);
});

test("freight validation: required when mode includes freight", () => {
  assert.throws(() => {
    assertQuotationFinalizePayload(
      {
        status: "OPEN",
        submissionDeadline: null,
        requireTechnicalBid: false,
        commercialComparisonMode: "GRAND_TOTAL",
        lineItems: [{ id: "l1", quantity: 10 }],
      },
      {
        deliveryLeadDays: 2,
        paymentTerms: "Net 30",
        asDraft: false,
        quoteValidUntil: undefined,
        commercialRemarks: undefined,
        isTechnicallyCompliant: true,
        technicalComplianceNote: undefined,
        lines: [
          {
            rfqLineItemId: "l1",
            quantity: 5,
            unitPrice: 100,
            gstPercent: 18,
            discountPercent: 0,
            freightAmount: undefined,
            warrantyMonths: 12,
            brandOffered: undefined,
            lineRemarks: undefined,
          },
        ],
      },
      0,
    );
  }, /Freight amount is required/);
});

test("freight validation: must be omitted when mode excludes freight", () => {
  assert.throws(() => {
    assertQuotationFinalizePayload(
      {
        status: "OPEN",
        submissionDeadline: null,
        requireTechnicalBid: false,
        commercialComparisonMode: "EX_GST_EXCLUDING_FREIGHT",
        lineItems: [{ id: "l1", quantity: 10 }],
      },
      {
        deliveryLeadDays: 2,
        paymentTerms: "Net 30",
        asDraft: false,
        quoteValidUntil: undefined,
        commercialRemarks: undefined,
        isTechnicallyCompliant: true,
        technicalComplianceNote: undefined,
        lines: [
          {
            rfqLineItemId: "l1",
            quantity: 5,
            unitPrice: 100,
            gstPercent: 18,
            discountPercent: 0,
            freightAmount: 0,
            warrantyMonths: 12,
            brandOffered: undefined,
            lineRemarks: undefined,
          },
        ],
      },
      0,
    );
  }, /must not be provided/);
});

