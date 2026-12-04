import test from "node:test";
import assert from "node:assert/strict";
import { reportsRepository } from "./repository.mts";
import { reportsService } from "./service.mts";

const buyerActor = { actorType: "BUYER" } as never;

function emptyDataset() {
  return {
    rfqs: [], vendors: [], auditLogs: [], negotiations: [], purchaseOrders: [], spendTransactions: [],
    counts: { rfqs: 0, vendors: 0, auditLogs: 0, negotiations: 0, purchaseOrders: 0, spendTransactions: 0, rfqStatusGroups: [], poStatusGroups: [] },
  };
}

test("empty buyer report distinguishes confirmed zero totals from unavailable rates", async (t) => {
  t.mock.method(reportsRepository, "fetchBuyerDataset", async () => emptyDataset() as never);
  const report = await reportsService.getBuyerReport({}, buyerActor);
  assert.equal(report.executive.kpis.totalRfqs, 0);
  assert.equal(report.executive.kpis.totalAwardedValue, 0);
  assert.equal(report.executive.kpis.poSpend, 0);
  assert.equal(report.executive.kpis.savingsAchieved, null);
  assert.equal(report.executive.kpis.avgRfqCycleDays, null);
  assert.equal(report.executive.kpis.savingsPercent, null);
  assert.equal(report.awards.summary.awardSuccessRate, null);
  assert.equal(report.purchaseOrders.total, 0);
  assert.equal(report.purchaseOrders.averageApprovalDays, null);
  assert.deepEqual(report.spend.byCategory, []);
  assert.equal(report.dataQuality.partial, false);
});

test("awarded value is not reported as budget spend and unavailable savings baselines are excluded", async (t) => {
  const date = new Date("2026-12-01T00:00:00Z");
  const row = (id: string, budgetAmount: number | null, awardedAmount: number) => ({
    id, rfqCode: id, title: id, category: "Materials", requestingDept: "Operations", deliveryLocation: null,
    status: "AWARDED", currency: "INR", createdAt: date, publishedAt: date, submissionDeadline: null,
    awardedAt: date, awardedAmount, budgetAmount, awardedVendorId: null, evaluationCompletedAt: null,
    rankingsApprovedAt: null, rankingsPublishedAt: null, createdById: "buyer-1", createdBy: { id: "buyer-1", name: "Buyer", email: "buyer@example.test" },
    awardedVendor: null, _count: { invitedVendors: 0, quotations: 0, negotiations: 0 }, quotations: [], bidRankings: [],
    purchaseOrders: [], invitedVendors: [],
  });
  const dataset = {
    ...emptyDataset(),
    rfqs: [row("rfq-without-baseline", null, 120), row("rfq-with-baseline", 250, 200)],
    counts: { rfqs: 2, vendors: 0, auditLogs: 0, negotiations: 0, purchaseOrders: 0, spendTransactions: 0, rfqStatusGroups: [{ status: "AWARDED", _count: { _all: 2 } }], poStatusGroups: [] },
  };
  t.mock.method(reportsRepository, "fetchBuyerDataset", async () => dataset as never);
  const report = await reportsService.getBuyerReport({}, buyerActor);
  assert.equal(report.executive.kpis.totalAwardedValue, 320);
  assert.equal(report.executive.kpis.poSpend, 0);
  assert.equal(report.savings.summary.totalBudget, 250);
  assert.equal(report.savings.summary.totalAwarded, 200);
  assert.equal(report.savings.summary.totalSavings, 50);
  assert.equal(report.savings.items.find((item) => item.rfqId === "rfq-without-baseline")?.savings, null);
});

test("mixed-currency award, spend, and savings totals stay separated", async (t) => {
  const date = new Date("2026-12-01T00:00:00Z");
  const makeRfq = (id: string, currency: string, budgetAmount: number, awardedAmount: number) => ({
    id, rfqCode: id, title: id, category: "Materials", requestingDept: "Operations", deliveryLocation: null,
    status: "AWARDED", currency, createdAt: date, publishedAt: date, submissionDeadline: null,
    awardedAt: date, awardedAmount, budgetAmount, awardedVendorId: null, evaluationCompletedAt: null,
    rankingsApprovedAt: null, rankingsPublishedAt: null, createdById: "buyer-1", createdBy: { id: "buyer-1", name: "Buyer", email: "buyer@example.test" },
    awardedVendor: null, _count: { invitedVendors: 0, quotations: 0, negotiations: 0 }, quotations: [], bidRankings: [],
    purchaseOrders: [], invitedVendors: [],
  });
  const dataset = {
    ...emptyDataset(),
    rfqs: [makeRfq("inr", "INR", 200, 150), makeRfq("usd", "USD", 100, 80)],
    spendTransactions: [
      { amount: 25, occurredAt: date, department: "Operations", category: "Materials", rfqId: "inr", purchaseOrderId: null, purchaseOrder: { currency: "INR", vendor: null, rfq: null }, rfq: { currency: "INR", category: "Materials", requestingDept: "Operations", awardedVendor: null } },
      { amount: 10, occurredAt: date, department: "Operations", category: "Materials", rfqId: "usd", purchaseOrderId: null, purchaseOrder: { currency: "USD", vendor: null, rfq: null }, rfq: { currency: "USD", category: "Materials", requestingDept: "Operations", awardedVendor: null } },
    ],
    counts: { rfqs: 2, vendors: 0, auditLogs: 0, negotiations: 0, purchaseOrders: 0, spendTransactions: 2, rfqStatusGroups: [{ status: "AWARDED", _count: { _all: 2 } }], poStatusGroups: [] },
  };
  t.mock.method(reportsRepository, "fetchBuyerDataset", async () => dataset as never);
  const report = await reportsService.getBuyerReport({}, buyerActor);
  assert.equal(report.executive.kpis.currencyMixed, true);
  assert.equal(report.executive.kpis.totalAwardedValue, null);
  assert.equal(report.executive.kpis.poSpendCurrencyMixed, true);
  assert.equal(report.executive.kpis.poSpend, null);
  assert.equal(report.executive.kpis.savingsCurrencyMixed, true);
  assert.equal(report.executive.kpis.savingsAchieved, null);
  assert.deepEqual(report.savings.summary.totalsByCurrency.map((entry) => [entry.currency, entry.totalSavings]), [["INR", 50], ["USD", 20]]);
  assert.deepEqual(report.executive.charts.monthlySpend.map((entry) => entry.name), ["Dec 2026 · INR", "Dec 2026 · USD"]);
});
