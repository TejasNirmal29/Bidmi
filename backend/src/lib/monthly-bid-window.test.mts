import assert from "node:assert/strict";
import { test } from "node:test";
import type { prismaUnscoped } from "@/lib/prisma.mts";
import { getEffectiveMonthlyBidWindow, getKolkataMonthWindow } from "./planLimits.mts";

const now = new Date("2026-12-23T10:00:00.000Z");
const start = new Date("2026-12-23T00:00:00.000Z");
const end = new Date("2027-01-23T00:00:00.000Z");
const verifiedPeriod = {
  currentPeriodStart: start,
  currentPeriodEnd: end,
  planPrice: { amountMinor: 2499900, currency: "INR", isApproved: true, razorpayPlanId: "plan_test_basic", effectiveFrom: new Date("2026-12-01T00:00:00.000Z") },
  payments: [{ amountMinor: 2499900, currency: "INR", providerCreatedAt: start, razorpayPaymentId: "pay_test_basic" }],
};

function fakeDb(periods: unknown[]) {
  return { organizationSubscription: { findMany: async () => periods } } as unknown as Pick<typeof prismaUnscoped, "organizationSubscription">;
}

test("a verified new subscription excludes earlier same-month RFQ usage", async () => {
  const window = await getEffectiveMonthlyBidWindow("org-one", now, fakeDb([verifiedPeriod]));
  assert.equal(window.usageWindowKey, "2026-12");
  assert.equal(window.windowStart.toISOString(), start.toISOString());
  assert.equal(window.windowEnd.toISOString(), getKolkataMonthWindow(now).windowEnd.toISOString());
});

test("a missing or mismatched payment cannot reset the RFQ usage window", async () => {
  const calendar = getKolkataMonthWindow(now);
  for (const period of [
    { ...verifiedPeriod, payments: [] },
    { ...verifiedPeriod, payments: [{ ...verifiedPeriod.payments[0], amountMinor: 1 }] },
    { ...verifiedPeriod, payments: [{ ...verifiedPeriod.payments[0], providerCreatedAt: new Date("2026-12-22T00:00:00.000Z") }] },
    { ...verifiedPeriod, planPrice: { ...verifiedPeriod.planPrice, isApproved: false } },
  ]) {
    const window = await getEffectiveMonthlyBidWindow("org-one", now, fakeDb([period]));
    assert.equal(window.windowStart.toISOString(), calendar.windowStart.toISOString());
  }
});
