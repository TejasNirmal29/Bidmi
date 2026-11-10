import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client.ts";
import { evaluateItemVendorQuotes, type VendorQuoteForEvaluation } from "./vendor-quote-evaluation.mts";

const now = new Date("2026-10-31T12:00:00Z");
function quote(id: string, overrides: Partial<VendorQuoteForEvaluation> = {}): VendorQuoteForEvaluation {
  return {
    id,
    vendorId: `vendor-${id}`,
    vendorName: id,
    status: "SUBMITTED",
    unitPrice: new Prisma.Decimal(100),
    quantityOffered: new Prisma.Decimal(10),
    discountAmount: new Prisma.Decimal(0),
    shippingAmount: new Prisma.Decimal(0),
    currency: "INR",
    validUntil: new Date("2026-11-30T00:00:00Z"),
    ...overrides,
  };
}

test("vendor quotation evaluation ranks comparable landed unit costs through L3", () => {
  const result = evaluateItemVendorQuotes(new Prisma.Decimal(5), [
    quote("fourth", { unitPrice: new Prisma.Decimal(130) }),
    quote("third", { unitPrice: new Prisma.Decimal(120) }),
    quote("second", { unitPrice: new Prisma.Decimal(110) }),
    quote("first", { unitPrice: new Prisma.Decimal(100) }),
  ], now);
  assert.deepEqual(Object.fromEntries(result.map(({ sourcingId, rank }) => [sourcingId, rank])), {
    fourth: null, third: "L3", second: "L2", first: "L1",
  });
  assert.equal(result.find(({ sourcingId }) => sourcingId === "first")?.evaluatedTotal, "500.00");
});

test("discount, freight and offered quantity affect evaluated cost without inferred GST", () => {
  const [result] = evaluateItemVendorQuotes(new Prisma.Decimal(5), [quote("landed", {
    unitPrice: new Prisma.Decimal(100),
    quantityOffered: new Prisma.Decimal(10),
    discountAmount: new Prisma.Decimal(100),
    shippingAmount: new Prisma.Decimal(50),
  })], now);
  assert.equal(result.evaluatedUnitCost, "95.00");
  assert.equal(result.evaluatedTotal, "475.00");
});

test("equal costs share rank and differing currencies are ranked separately", () => {
  const result = evaluateItemVendorQuotes(new Prisma.Decimal(2), [
    quote("a", { unitPrice: new Prisma.Decimal(100) }),
    quote("b", { unitPrice: new Prisma.Decimal(100) }),
    quote("usd", { unitPrice: new Prisma.Decimal(1), currency: "USD" }),
  ], now);
  assert.deepEqual(Object.fromEntries(result.map(({ sourcingId, rank }) => [sourcingId, rank])), { a: "L1", b: "L1", usd: "L1" });
});

test("non-comparable quotes are excluded with explicit reasons", () => {
  const result = evaluateItemVendorQuotes(new Prisma.Decimal(5), [
    quote("short", { quantityOffered: new Prisma.Decimal(4) }),
    quote("expired", { validUntil: new Date("2026-10-30T00:00:00Z") }),
    quote("withdrawn", { status: "WITHDRAWN" }),
  ], now);
  assert.deepEqual(result.map(({ exclusionReason, rank }) => [exclusionReason, rank]), [
    ["Insufficient offered quantity", null], ["Expired", null], ["Not submitted", null],
  ]);
});
