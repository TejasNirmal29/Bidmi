import assert from "node:assert/strict";
import test from "node:test";
import { calculateInrLineTotal, formatInrPaise } from "./iravyaProcurementPricing.mjs";

test("Procurement line totals multiply INR paise by fractional quantities with half-up rounding", () => {
  assert.equal(formatInrPaise(calculateInrLineTotal("99.99", "2.500")), "249.98");
  assert.equal(formatInrPaise(calculateInrLineTotal("1234.56", "3")), "3,703.68");
  assert.equal(formatInrPaise(calculateInrLineTotal("0.01", "0.500")), "0.01");
});

test("Procurement line totals reject malformed inputs", () => {
  assert.equal(calculateInrLineTotal("abc", "2"), null);
  assert.equal(calculateInrLineTotal("10.00", "1x"), null);
});
