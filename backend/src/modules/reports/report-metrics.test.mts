import test from "node:test";
import assert from "node:assert/strict";
import { ReportQueryDto } from "./dto.mts";
import { bucketSum, computeSavings, monthKey, resolveRfqBudgetAmount } from "./report-metrics.mts";

test("report query rejects an inverted date range", () => {
  const parsed = ReportQueryDto.safeParse({ fromDate: "2026-12-05T00:00:00Z", toDate: "2026-12-04T00:00:00Z" });
  assert.equal(parsed.success, false);
});

test("report month grouping follows Asia/Kolkata calendar boundaries", () => {
  assert.equal(monthKey("2026-03-31T18:29:59.999Z"), "2026-03");
  assert.equal(monthKey("2026-03-31T18:30:00.000Z"), "2026-04");
});

test("savings remain unavailable without a real budget or quote baseline", () => {
  const baseline = resolveRfqBudgetAmount({ awardedAmount: 120 });
  assert.deepEqual(baseline, { budgetAmount: null, budgetSource: "UNAVAILABLE" });
  assert.deepEqual(computeSavings(baseline.budgetAmount, 120), {
    budgetAmount: null,
    awardedAmount: 120,
    savings: null,
    savingsPercent: null,
  });
});

test("report monetary buckets retain paise precision", () => {
  const rows = bucketSum([{ vendor: "A", amount: 10.235 }, { vendor: "A", amount: 4.1 }], (row) => row.vendor, (row) => row.amount);
  assert.deepEqual(rows, [{ name: "A", value: 14.34 }]);
});
