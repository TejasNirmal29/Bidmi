import assert from "node:assert/strict";
import test from "node:test";
import { activePlanUsageWarnings, displayIntervalForPlan, hasActivePaidPeriod, targetPlanUsageWarnings, visibleCustomerPlans } from "./billing-plan-visibility.mjs";

const plans = ["BASIC", "BUSINESS", "ENTERPRISE", "PRIVATE"].map((code) => ({ code }));
const codes = (items) => items.map((item) => item.code);
const now = Date.parse("2026-12-13T00:00:00Z");

test("active paid organizations see their current tier and higher tiers only", () => {
  for (const [currentPlanCode, expected] of [
    ["BASIC", ["BASIC", "BUSINESS", "ENTERPRISE"]],
    ["BUSINESS", ["BUSINESS", "ENTERPRISE"]],
    ["ENTERPRISE", ["ENTERPRISE"]],
  ]) {
    assert.deepEqual(codes(visibleCustomerPlans(plans, { currentPlanCode, activePaidPeriod: true })), expected);
  }
});

test("scheduled cancellation keeps the active tier rule through the paid period", () => {
  const subscription = { status: "SCHEDULED_CANCELLATION", paidAccessActive: true, currentPeriodEnd: "2026-12-20T00:00:00Z" };
  assert.equal(hasActivePaidPeriod(subscription, now), true);
  assert.deepEqual(codes(visibleCustomerPlans(plans, { currentPlanCode: "BUSINESS", activePaidPeriod: hasActivePaidPeriod(subscription, now) })), ["BUSINESS", "ENTERPRISE"]);
});

test("expired paid periods show all public tiers even if a stored status is stale", () => {
  const subscription = { status: "ACTIVE", paidAccessActive: true, currentPeriodEnd: "2026-12-12T00:00:00Z" };
  assert.equal(hasActivePaidPeriod(subscription, now), false);
  assert.deepEqual(codes(visibleCustomerPlans(plans, { currentPlanCode: "BUSINESS", activePaidPeriod: hasActivePaidPeriod(subscription, now) })), ["BASIC", "BUSINESS", "ENTERPRISE"]);
});

test("current annual plan stays annual when browsing monthly higher-tier prices", () => {
  const base = { currentPlanCode: "BUSINESS", currentInterval: "YEAR", selectedInterval: "MONTH", activePaidPeriod: true };
  assert.equal(displayIntervalForPlan({ ...base, planCode: "BUSINESS" }), "YEAR");
  assert.equal(displayIntervalForPlan({ ...base, planCode: "ENTERPRISE" }), "MONTH");
  assert.equal(displayIntervalForPlan({ ...base, planCode: "BUSINESS", activePaidPeriod: false }), "MONTH");
});

test("over-limit warnings preserve checkout and ignore the old monthly bid count", () => {
  assert.deepEqual(
    targetPlanUsageWarnings(
      { employees: 5, superAdmins: 2, vendors: 30, monthlyBids: 900, storageUsedMb: 12 },
      { maxEmployees: 2, maxSuperAdmins: 1, maxVendors: null, monthlyBidLimit: 250, storageMb: 10 },
    ).map(({ label, current, limit, excess }) => ({ label, current, limit, excess })),
    [
      { label: "Employees", current: 5, limit: 2, excess: 3 },
      { label: "Organization admins", current: 2, limit: 1, excess: 1 },
      { label: "Storage (MB)", current: 12, limit: 10, excess: 2 },
    ],
  );
});

test("active plan usage warnings include monthly published RFQs when active plan limit is exceeded", () => {
  assert.deepEqual(
    activePlanUsageWarnings(
      { employees: 2, superAdmins: 1, vendors: 10, monthlyBids: 260, storageUsedMb: 50 },
      { maxEmployees: 2, maxSuperAdmins: 1, maxVendors: null, monthlyBidLimit: 250, storageMb: null },
    ).map(({ label, current, limit, excess }) => ({ label, current, limit, excess })),
    [{ label: "Monthly published RFQs", current: 260, limit: 250, excess: 10 }],
  );
});
