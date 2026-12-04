import test from "node:test";
import assert from "node:assert/strict";
import { buildIndiaReportDatePresets, isValidIndiaDateRange, rangeToParams } from "./reportDateRange.mjs";

test("date range boundaries use complete Asia/Kolkata calendar days", () => {
  assert.deepEqual(rangeToParams([new Date(2026, 3, 1), new Date(2026, 3, 1)]), {
    fromDate: "2026-03-31T18:30:00.000Z",
    toDate: "2026-04-01T18:29:59.999Z",
  });
});

test("financial year preset starts on April 1 in Asia/Kolkata", () => {
  const presets = buildIndiaReportDatePresets(new Date("2027-01-05T04:00:00.000Z"));
  const fiscalYear = presets.find(({ label }) => label === "This financial year");
  assert.ok(fiscalYear);
  assert.deepEqual(rangeToParams(fiscalYear.value), {
    fromDate: "2026-03-31T18:30:00.000Z",
    toDate: "2027-01-05T18:29:59.999Z",
  });
});

test("date presets include all supported report periods", () => {
  assert.deepEqual(buildIndiaReportDatePresets(new Date("2026-12-04T12:00:00.000Z")).map(({ label }) => label), [
    "Today", "Last 7 days", "Last 30 days", "This month", "Last month", "This quarter", "This financial year",
  ]);
});

test("reversed date ranges are rejected", () => {
  const range = [new Date(2026, 0, 2), new Date(2026, 0, 1)];
  assert.equal(isValidIndiaDateRange(range), false);
  assert.deepEqual(rangeToParams(range), {});
});
