import assert from "node:assert/strict";
import test from "node:test";
import { getIndiaCalendarMonthStart } from "./billing-period.mts";

test("India billing month boundary changes at midnight Asia/Kolkata", () => {
  assert.equal(getIndiaCalendarMonthStart(new Date("2026-01-31T18:29:59.999Z")).toISOString(), "2025-12-31T18:30:00.000Z");
  assert.equal(getIndiaCalendarMonthStart(new Date("2026-01-31T18:30:00.000Z")).toISOString(), "2026-01-31T18:30:00.000Z");
});

test("India billing month calculation is independent of host-local timezone", () => {
  assert.equal(getIndiaCalendarMonthStart(new Date("2026-03-01T00:00:00Z")).toISOString(), "2026-02-28T18:30:00.000Z");
  assert.throws(() => getIndiaCalendarMonthStart(new Date(Number.NaN)), TypeError);
});
