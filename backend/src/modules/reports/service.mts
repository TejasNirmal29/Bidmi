import type { JWTPayload } from "@/modules/auth/interface.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { ReportQueryDtoType } from "./dto.mts";
import { reportsRepository } from "./repository.mts";
import {
  average,
  bucketCount,
  bucketSum,
  computeSavings,
  daysBetween,
  isActiveRfq,
  isBiddingOpen,
  isClosingToday,
  isCountablePo,
  isOverdue,
  isPendingAward,
  isPendingEvaluation,
  monthKey,
  monthLabel,
  resolveRfqBudgetAmount,
  periodDate,
  rfqNeedsDecision,
  toNumber,
  topN,
  yearKey,
  yearLabel,
} from "./report-metrics.mts";

type BuyerDataset = Awaited<
  ReturnType<typeof reportsRepository.fetchBuyerDataset>
>;
type BuyerRfqRow = BuyerDataset["rfqs"][number];
type VendorDataset = Awaited<
  ReturnType<typeof reportsRepository.fetchVendorDataset>
>;

function amountsByCurrency<T>(items: T[], currencyFn: (item: T) => string, amountFn: (item: T) => number) {
  const totals = new Map<string, number>();
  for (const item of items) {
    const currency = currencyFn(item) || "INR";
    totals.set(currency, (totals.get(currency) ?? 0) + amountFn(item));
  }
  return [...totals].map(([currency, amount]) => ({ currency, amount: roundMoney(amount) }));
}

function currencySafeTotal(totals: Array<{ currency: string; amount: number }>) {
  return {
    value: totals.length > 1 ? null : (totals[0]?.amount ?? 0),
    currency: totals[0]?.currency ?? "INR",
    mixed: totals.length > 1,
  };
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function assertBuyer(actor: JWTPayload) {
  if (actor.actorType !== "BUYER") {
    throw new AppError("Buyer access required", 403);
  }
}

function assertVendor(actor: JWTPayload) {
  if (actor.actorType !== "VENDOR" || !actor.vendorId) {
    throw new AppError("Vendor access required", 403);
  }
}

function buildMonthlyTrend(
  items: Array<{ date: Date | string; value: number; currency?: string }>,
) {
  const buckets = new Map<string, { period: string; currency?: string; value: number }>();
  for (const item of items) {
    const period = monthKey(item.date);
    const currency = item.currency;
    const key = currency ? `${period}::${currency}` : period;
    const bucket = buckets.get(key) ?? { period, ...(currency ? { currency } : {}), value: 0 };
    bucket.value += item.value;
    buckets.set(key, bucket);
  }
  return [...buckets.values()]
    .sort((a, b) => a.period.localeCompare(b.period) || (a.currency ?? "").localeCompare(b.currency ?? ""))
    .map(({ period, currency, value }) => ({ name: `${monthLabel(period)}${currency ? ` · ${currency}` : ""}`, ...(currency ? { currency } : {}), value: Math.round(value * 100) / 100 }));
}

type SpendTransactionRow = {
  amount: import("@/modules/shared/lib/decimalish.mts").Decimalish;
  occurredAt: Date;
  department?: string | null;
  category?: string | null;
  rfqId?: string | null;
  purchaseOrderId?: string | null;
  purchaseOrder?: {
    currency?: string;
    vendor?: { tradingName?: string | null } | null;
    rfq?: { category?: string | null; requestingDept?: string | null } | null;
  } | null;
  rfq?: {
    category?: string | null;
    requestingDept?: string | null;
    awardedVendor?: { tradingName?: string | null } | null;
  } | null;
};

function sumLedgerSpend(transactions: SpendTransactionRow[]) {
  return transactions.reduce((sum, tx) => sum + toNumber(tx.amount), 0);
}

function spendByRfqMap(transactions: SpendTransactionRow[]) {
  const map = new Map<string, number>();
  for (const tx of transactions) {
    if (!tx.rfqId) continue;
    map.set(tx.rfqId, (map.get(tx.rfqId) ?? 0) + toNumber(tx.amount));
  }
  return map;
}

function spendByPoMap(transactions: SpendTransactionRow[]) {
  const map = new Map<string, number>();
  for (const tx of transactions) {
    if (!tx.purchaseOrderId) continue;
    map.set(
      tx.purchaseOrderId,
      (map.get(tx.purchaseOrderId) ?? 0) + toNumber(tx.amount),
    );
  }
  return map;
}

function poSpendAmount(
  po: { id?: string; netPayableAmount: import("@/modules/shared/lib/decimalish.mts").Decimalish },
  ledgerByPo: Map<string, number>,
) {
  if (po.id && ledgerByPo.has(po.id)) {
    return ledgerByPo.get(po.id)!;
  }
  return toNumber(po.netPayableAmount);
}

function buildPeriodBreakdown<T extends { date?: Date | string | null }>(
  items: T[],
  keyFn: (date: Date | string) => string,
  labelFn: (key: string) => string,
  valueFn: (item: T) => number,
  extraFns?: {
    budgetAmount?: (item: T) => number;
    awardedAmount?: (item: T) => number;
    spend?: (item: T) => number;
  },
) {
  const buckets = new Map<string, { period: string; currency?: string; value: number; budgetAmount: number; awardedAmount: number; spend: number; count: number }>();
  for (const item of items) {
    if (!item.date) continue;
    const period = keyFn(item.date);
    const currency = (item as T & { currency?: string }).currency;
    const key = currency ? `${period}::${currency}` : period;
    if (!buckets.has(key)) {
      buckets.set(key, {
        period,
        ...(currency ? { currency } : {}),
        value: 0,
        budgetAmount: 0,
        awardedAmount: 0,
        spend: 0,
        count: 0,
      });
    }
    const bucket = buckets.get(key)!;
    bucket.value += valueFn(item) || 0;
    bucket.budgetAmount += extraFns?.budgetAmount?.(item) ?? 0;
    bucket.awardedAmount += extraFns?.awardedAmount?.(item) ?? 0;
    bucket.spend += extraFns?.spend?.(item) ?? 0;
    bucket.count += 1;
  }
  return [...buckets.values()]
    .sort((a, b) => a.period.localeCompare(b.period) || (a.currency ?? "").localeCompare(b.currency ?? ""))
    .map((bucket) => ({
      key: bucket.currency ? `${bucket.period}::${bucket.currency}` : bucket.period,
      name: `${labelFn(bucket.period)}${bucket.currency ? ` · ${bucket.currency}` : ""}`,
      ...(bucket.currency ? { currency: bucket.currency } : {}),
      value: Math.round(bucket.value * 100) / 100,
      budgetAmount: Math.round(bucket.budgetAmount * 100) / 100,
      awardedAmount: Math.round(bucket.awardedAmount * 100) / 100,
      spend: Math.round(bucket.spend * 100) / 100,
      rfqCount: bucket.count,
      savingsPercent:
        bucket.budgetAmount > 0
          ? Math.round((bucket.value / bucket.budgetAmount) * 1000) / 10
          : null,
    }));
}

class ReportsService {
  async getBuyerReport(params: ReportQueryDtoType, actor: JWTPayload) {
    assertBuyer(actor);
    const { rfqs, vendors, auditLogs, negotiations, purchaseOrders, spendTransactions, counts } =
      await reportsRepository.fetchBuyerDataset(params);

    const rfqRows = rfqs as BuyerRfqRow[];
    const ledgerByRfq = spendByRfqMap(spendTransactions);
    const awardedRfqs = rfqRows.filter((r) =>
      ["AWARDED", "CONTRACTING", "COMPLETED"].includes(r.status),
    );
    const cancelledRfqs = rfqRows.filter((r) => r.status === "CANCELLED");
    const activeRfqs = rfqRows.filter((r) => isActiveRfq(r.status));
    const truncatedSources = [
      { name: "RFQs", total: counts.rfqs, limit: 200 }, { name: "Vendors", total: counts.vendors, limit: 500 }, { name: "Audit events", total: counts.auditLogs, limit: 300 },
      { name: "Negotiations", total: counts.negotiations, limit: 300 }, { name: "Purchase orders", total: counts.purchaseOrders, limit: 100 }, { name: "Budget spend entries", total: counts.spendTransactions, limit: 500 },
    ].filter((source) => source.total > source.limit).map(({ name, total, limit }) => ({ name, total, loaded: limit }));
    const nestedLimits = [
      { name: "RFQ vendor invitations", limit: 500, total: rfqs.reduce((sum, rfq) => sum + rfq._count.invitedVendors, 0), loaded: rfqs.reduce((sum, rfq) => sum + Math.min(rfq._count.invitedVendors, 500), 0) },
      { name: "RFQ quotations", limit: 200, total: rfqs.reduce((sum, rfq) => sum + rfq._count.quotations, 0), loaded: rfqs.reduce((sum, rfq) => sum + Math.min(rfq._count.quotations, 200), 0) },
    ].filter((source) => source.total > source.loaded).map(({ name, total, loaded }) => ({ name, total, loaded }));
    truncatedSources.push(...nestedLimits);
    const exactStatusCounts = Object.fromEntries(counts.rfqStatusGroups.map((group) => [group.status, group._count._all]));
    const poRows = purchaseOrders.map((po) => ({
      id: po.id,
      poCode: po.poCode,
      origin: po.origin,
      status: po.status,
      currency: po.currency,
      amount: toNumber(po.netPayableAmount),
      vendor: po.origin === "IRAVYA" ? "Iravya Procurement" : (po.vendorNameSnapshot ?? po.vendor?.tradingName ?? "—"),
      rfqCode: po.rfq?.rfqCode ?? "—",
      createdAt: po.createdAt,
      issuedAt: po.issuedAt,
      approvalDays: daysBetween(po.submittedAt, po.approvedAt),
    }));
    const poStatusGroups = counts.poStatusGroups;
    const poCurrencyGroups = (statuses: string[]) => {
      const byCurrency = new Map<string, number>();
      for (const group of poStatusGroups.filter((entry) => statuses.includes(entry.status))) {
        byCurrency.set(group.currency, (byCurrency.get(group.currency) ?? 0) + Number(group._sum.netPayableAmount ?? 0));
      }
      return [...byCurrency].map(([currency, amount]) => ({ currency, amount: roundMoney(amount) }));
    };
    const poCountForStatuses = (statuses: string[]) => poStatusGroups.filter((entry) => statuses.includes(entry.status)).reduce((sum, entry) => sum + entry._count._all, 0);
    const approvedPoStatuses = ["APPROVED", "ISSUED", "ACKNOWLEDGED", "DELIVERED"];
    const openPoStatuses = ["APPROVED", "ISSUED", "ACKNOWLEDGED"];
    const approvalDurations = poRows.map((row) => row.approvalDays).filter((value): value is number => value != null);
    const exactStatusTotal = (statuses: string[]) => statuses.reduce((sum, status) => sum + (exactStatusCounts[status] ?? 0), 0);
    const exactAwardedCount = exactStatusTotal(["AWARDED", "CONTRACTING", "COMPLETED"]);
    const exactCancelledCount = exactStatusTotal(["CANCELLED"]);
    const exactActiveCount = exactStatusTotal(["PUBLISHED", "CLARIFICATION", "OPEN", "CLOSED", "EVALUATION", "NEGOTIATION", "FINAL_EVALUATION", "AWARD_RECOMMENDATION", "RE_EVALUATION"]);

    const awardedCurrencies = [
      ...new Set(awardedRfqs.map((r) => r.currency || "INR")),
    ];
    const awardedTotalsByCurrency = amountsByCurrency(awardedRfqs, (r) => r.currency || "INR", (r) => toNumber(r.awardedAmount));
    const awardedTotal = currencySafeTotal(awardedTotalsByCurrency);
    const reportCurrency = awardedTotal.currency;
    const currencyMixed = awardedTotal.mixed;
    const spendTotalsByCurrency = amountsByCurrency(spendTransactions, (tx) => tx.purchaseOrder?.currency ?? tx.purchaseOrder?.rfq?.currency ?? tx.rfq?.currency ?? "INR", (tx) => toNumber(tx.amount));
    const spendTotal = currencySafeTotal(spendTotalsByCurrency);

    const savingsItems = awardedRfqs
      .filter((r) => toNumber(r.awardedAmount) > 0)
      .map((r) => {
        const { budgetAmount, budgetSource } = resolveRfqBudgetAmount(r);
        const awardedAmount = toNumber(r.awardedAmount);
        return {
          rfqId: r.id,
          rfqCode: r.rfqCode,
          title: r.title,
          category: r.category,
          department: r.requestingDept,
          currency: r.currency,
          awardedAt: r.awardedAt,
          date: periodDate(r.awardedAt, r.publishedAt, r.createdAt),
          budgetSource,
          ...computeSavings(budgetAmount, awardedAmount),
        };
      });

    const comparableSavingsItems = savingsItems.filter((s) => s.budgetAmount != null && s.savings != null);
    const savingsByCurrency = new Map<string, { budget: number; awarded: number; savings: number }>();
    for (const item of comparableSavingsItems) {
      const currency = item.currency || "INR";
      const totals = savingsByCurrency.get(currency) ?? { budget: 0, awarded: 0, savings: 0 };
      totals.budget += item.budgetAmount ?? 0;
      totals.awarded += item.awardedAmount;
      totals.savings += item.savings ?? 0;
      savingsByCurrency.set(currency, totals);
    }
    const savingsTotalsByCurrency = [...savingsByCurrency].map(([currency, totals]) => ({
      currency,
      totalBudget: roundMoney(totals.budget),
      totalAwarded: roundMoney(totals.awarded),
      totalSavings: roundMoney(totals.savings),
      savingsPercent: totals.budget > 0 ? Math.round((totals.savings / totals.budget) * 1000) / 10 : null,
    }));
    const savingsCurrencyMixed = savingsTotalsByCurrency.length > 1;
    const singleSavingsCurrency = savingsTotalsByCurrency[0];
    const hasComparableSavings = comparableSavingsItems.length > 0;
    const totalSavings = savingsCurrencyMixed ? null : (hasComparableSavings ? singleSavingsCurrency?.totalSavings ?? 0 : null);
    const totalBudget = savingsCurrencyMixed ? null : (hasComparableSavings ? singleSavingsCurrency?.totalBudget ?? 0 : null);
    const totalAwardedForSavings = savingsCurrencyMixed ? null : (hasComparableSavings ? singleSavingsCurrency?.totalAwarded ?? 0 : null);
    const savingsPercent = savingsCurrencyMixed ? null : (singleSavingsCurrency?.savingsPercent ?? null);

    const savingsByMonth = buildPeriodBreakdown(
      comparableSavingsItems,
      monthKey,
      monthLabel,
      (s) => s.savings,
      {
        budgetAmount: (s) => s.budgetAmount,
        awardedAmount: (s) => s.awardedAmount,
      },
    );
    const savingsByYear = buildPeriodBreakdown(
      comparableSavingsItems,
      yearKey,
      yearLabel,
      (s) => s.savings,
      {
        budgetAmount: (s) => s.budgetAmount,
        awardedAmount: (s) => s.awardedAmount,
      },
    );

    const spendItems = awardedRfqs
      .map((r) => {
        const ledgerSpend = ledgerByRfq.get(r.id) ?? 0;
        const spend = ledgerSpend;
        const poDate = (r.purchaseOrders ?? []).find((po) => po.issuedAt)?.issuedAt;
        const ledgerDate = spendTransactions.find((tx) => tx.rfqId === r.id)?.occurredAt;
        return {
          rfqId: r.id,
          rfqCode: r.rfqCode,
          title: r.title,
          category: r.category,
          department: r.requestingDept,
          vendor: r.awardedVendor?.tradingName ?? "Unassigned",
          currency: r.currency,
          spend,
          awardedAmount: toNumber(r.awardedAmount),
          awardedAt: r.awardedAt,
          date: ledgerDate ?? r.awardedAt ?? poDate ?? r.createdAt,
        };
      })
      .filter((row) => row.spend !== 0);
    const spendByMonth = buildPeriodBreakdown(
      spendItems,
      monthKey,
      monthLabel,
      (s) => s.spend,
      { spend: (s) => s.spend },
    );
    const spendByYear = buildPeriodBreakdown(
      spendItems,
      yearKey,
      yearLabel,
      (s) => s.spend,
      { spend: (s) => s.spend },
    );

    const cycleDays = awardedRfqs
      .map((r) => daysBetween(r.createdAt, r.awardedAt))
      .filter((d): d is number => d != null);

    const evalDays = rfqRows
      .filter((r) => r.evaluationCompletedAt)
      .map((r) => daysBetween(r.submissionDeadline ?? r.publishedAt, r.evaluationCompletedAt))
      .filter((d): d is number => d != null);

    const awardDays = awardedRfqs
      .map((r) => daysBetween(r.evaluationCompletedAt, r.awardedAt))
      .filter((d): d is number => d != null);

    const periodStart = params.fromDate ?? null;
    const newVendorSince = periodStart
      ? new Date(periodStart)
      : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const newVendors = vendors.filter(
      (v) => new Date(v.createdAt) >= newVendorSince && (!params.toDate || new Date(v.createdAt) <= params.toDate),
    ).length;

    const activeVendorIds = new Set<string>();
    for (const rfq of rfqRows) {
      for (const inv of rfq.invitedVendors) {
        activeVendorIds.add(inv.vendorId);
      }
    }

    const vendorStats: Record<
      string,
      {
        vendorId: string;
        name: string;
        vendorCode: string;
        invited: number;
        participated: number;
        won: number;
        lost: number;
        rankSum: number;
        rankCount: number;
        awardedValueByCurrency: Record<string, number>;
        responseTimes: number[];
      }
    > = {};

    for (const rfq of rfqRows) {
      const quotedVendorIds = new Set(
        (rfq.quotations ?? []).map((q) => q.vendorId),
      );
      for (const inv of rfq.invitedVendors) {
        const vendor = vendors.find((v) => v.id === inv.vendorId);
        if (!vendorStats[inv.vendorId]) {
          vendorStats[inv.vendorId] = {
            vendorId: inv.vendorId,
            name: vendor?.tradingName ?? inv.vendorId,
            vendorCode: vendor?.vendorCode ?? "—",
            invited: 0,
            participated: 0,
            won: 0,
            lost: 0,
            rankSum: 0,
            rankCount: 0,
            awardedValueByCurrency: {},
            responseTimes: [],
          };
        }
        const stat = vendorStats[inv.vendorId];
        stat.invited += 1;
        if (quotedVendorIds.has(inv.vendorId)) {
          stat.participated += 1;
          const quote = rfq.quotations?.find((q) => q.vendorId === inv.vendorId);
          if (quote?.submittedAt && inv.invitedAt) {
            const hrs =
              (new Date(quote.submittedAt).getTime() -
                new Date(inv.invitedAt).getTime()) /
              (1000 * 60 * 60);
            if (hrs >= 0) stat.responseTimes.push(hrs);
          }
        }
        if (rfq.awardedVendorId === inv.vendorId) {
          stat.won += 1;
          const awardCurrency = rfq.currency || "INR";
          stat.awardedValueByCurrency[awardCurrency] = (stat.awardedValueByCurrency[awardCurrency] ?? 0) + toNumber(rfq.awardedAmount);
        } else if (
          ["AWARDED", "CONTRACTING", "COMPLETED"].includes(rfq.status) &&
          quotedVendorIds.has(inv.vendorId)
        ) {
          stat.lost += 1;
        }
      }
      for (const rank of rfq.bidRankings ?? []) {
        const stat = vendorStats[rank.vendorId];
        if (!stat) continue;
        if (rank.rankPosition != null) {
          stat.rankSum += rank.rankPosition;
          stat.rankCount += 1;
        }
      }
    }

    const vendorPerformance = Object.values(vendorStats).map((v) => {
      const awardedValueByCurrency = Object.entries(v.awardedValueByCurrency).map(([currency, amount]) => ({ currency, amount: roundMoney(amount) }));
      return {
      vendorId: v.vendorId,
      vendorCode: v.vendorCode,
      name: v.name,
      rfqsInvited: v.invited,
      rfqsParticipated: v.participated,
      rfqsWon: v.won,
      rfqsLost: v.lost,
      winRate:
        v.participated > 0
          ? Math.round((v.won / v.participated) * 1000) / 10
          : null,
      responseRate:
        v.invited > 0
          ? Math.round((v.participated / v.invited) * 1000) / 10
          : null,
      averageRanking:
        v.rankCount > 0
          ? Math.round((v.rankSum / v.rankCount) * 10) / 10
          : null,
      averageResponseHours:
        v.responseTimes.length > 0 ? Math.round(average(v.responseTimes)) : null,
      totalAwardedValue: awardedValueByCurrency.length > 1 ? null : (awardedValueByCurrency[0]?.amount ?? 0),
      awardedValueByCurrency,
      awardValueCurrencyMixed: awardedValueByCurrency.length > 1,
    };
    });

    const topVendors = topN(vendorPerformance.flatMap((vendor) => vendor.awardedValueByCurrency.map(({ currency, amount }) => ({
      ...vendor,
      name: `${vendor.name} · ${currency}`,
      currency,
      totalAwardedValue: amount,
    }))).sort((a, b) => b.totalAwardedValue - a.totalAwardedValue));
    const topPerformers = topN(
      [...vendorPerformance]
        .filter((v) => v.averageRanking != null)
        .sort((a, b) => (a.averageRanking ?? 99) - (b.averageRanking ?? 99)),
    );
    const mostResponsive = topN(
      [...vendorPerformance]
        .filter((v) => v.averageResponseHours != null)
        .sort(
          (a, b) =>
            (a.averageResponseHours ?? Infinity) -
            (b.averageResponseHours ?? Infinity),
        ),
    );

    const buyerStats: Record<
      string,
      { buyerId: string; name: string; rfqsManaged: number; rfqsAwarded: number; savingsByCurrency: Record<string, number>; cycleDays: number[] }
    > = {};
    for (const rfq of rfqRows) {
      if (!buyerStats[rfq.createdById]) {
        buyerStats[rfq.createdById] = {
          buyerId: rfq.createdById,
          name: rfq.createdBy?.name ?? "Unknown",
          rfqsManaged: 0,
          rfqsAwarded: 0,
          savingsByCurrency: {},
          cycleDays: [],
        };
      }
      const stat = buyerStats[rfq.createdById];
      stat.rfqsManaged += 1;
      if (["AWARDED", "CONTRACTING", "COMPLETED"].includes(rfq.status)) {
        stat.rfqsAwarded += 1;
        const saving = savingsItems.find((s) => s.rfqId === rfq.id);
        if (saving?.savings != null) {
          const currency = saving.currency || "INR";
          stat.savingsByCurrency[currency] = (stat.savingsByCurrency[currency] ?? 0) + saving.savings;
        }
        const cycle = daysBetween(rfq.createdAt, rfq.awardedAt);
        if (cycle != null) stat.cycleDays.push(cycle);
      }
    }

    const teamPerformance = Object.values(buyerStats).map((b) => {
      const savingsByCurrency = Object.entries(b.savingsByCurrency).map(([currency, amount]) => ({ currency, amount: roundMoney(amount) }));
      return {
        buyerId: b.buyerId,
        name: b.name,
        rfqsManaged: b.rfqsManaged,
        rfqsAwarded: b.rfqsAwarded,
        cycleDays: b.cycleDays,
        avgCycleDays: b.cycleDays.length > 0 ? Math.round(average(b.cycleDays) * 10) / 10 : null,
        savingsGenerated: savingsByCurrency.length > 1 ? null : (savingsByCurrency[0]?.amount ?? 0),
        savingsByCurrency,
      };
    });

    const reEvaluationRfqs = rfqRows.filter(
      (r) => r.status === "RE_EVALUATION",
    );

    const agingRfqs = rfqRows
      .filter((r) => isActiveRfq(r.status))
      .map((r) => ({
        rfqId: r.id,
        rfqCode: r.rfqCode,
        title: r.title,
        status: r.status,
        ageDays: daysBetween(r.createdAt, new Date()) ?? 0,
        department: r.requestingDept,
        deadline: r.submissionDeadline,
        overdue: isOverdue(r.submissionDeadline, r.status),
      }))
      .sort((a, b) => b.ageDays - a.ageDays);

    const today = new Date();

    return {
      period: {
        fromDate: params.fromDate ?? null,
        toDate: params.toDate ?? null,
      },
      dataQuality: { partial: truncatedSources.length > 0, truncatedSources },
      executive: {
        kpis: {
          totalRfqs: counts.rfqs,
          activeRfqs: exactActiveCount,
          awardedRfqs: exactAwardedCount,
          cancelledRfqs: exactCancelledCount,
          totalSpend: awardedTotal.value,
          totalAwardedValue: awardedTotal.value,
          awardedValueByCurrency: awardedTotalsByCurrency,
          poSpend: spendTotal.value,
          poSpendByCurrency: spendTotalsByCurrency,
          poSpendCurrency: spendTotal.currency,
          poSpendCurrencyMixed: spendTotal.mixed,
          savingsAchieved: totalSavings,
          savingsByCurrency: savingsTotalsByCurrency,
          savingsCurrencyMixed,
          savingsPercent,
          currency: reportCurrency,
          currencyMixed,
          activeVendors: activeVendorIds.size,
          vendorsInvited: activeVendorIds.size,
          newVendors,
          newVendorsHint: periodStart ? "in selected period" : "last 30 days",
          avgRfqCycleDays: cycleDays.length > 0 ? Math.round(average(cycleDays) * 10) / 10 : null,
          pendingApprovals: rfqRows.filter((r) => rfqNeedsDecision(r)).length,
        },
        charts: {
          monthlySpend: buildMonthlyTrend(spendTransactions.map((tx) => ({ date: tx.occurredAt, value: toNumber(tx.amount), currency: tx.purchaseOrder?.currency ?? tx.purchaseOrder?.rfq?.currency ?? tx.rfq?.currency ?? "INR" }))),
          rfqVolume: buildMonthlyTrend(
            rfqRows.map((r) => ({ date: r.createdAt, value: 1 })),
          ),
          vendorParticipation: buildMonthlyTrend(
            rfqRows.flatMap((r) =>
              (r.quotations ?? []).map((q) => ({
                date: q.submittedAt ?? r.createdAt,
                value: 1,
              })),
            ),
          ),
          savingsTrend: buildMonthlyTrend(
            savingsItems
              .filter((s) => s.date)
              .filter((s) => s.savings != null)
              .map((s) => ({ date: s.date as Date | string, value: s.savings, currency: s.currency || "INR" })),
          ),
          categorySpend: bucketSum(spendTransactions, (tx) => tx.category ?? tx.purchaseOrder?.rfq?.category ?? tx.rfq?.category, (tx) => toNumber(tx.amount)),
        },
      },
      rfq: {
        statusReport: Object.entries(exactStatusCounts).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
        agingReport: topN(agingRfqs, 20),
        completionReport: bucketCount(
          rfqRows.filter((r) =>
            ["AWARDED", "CONTRACTING", "COMPLETED", "CANCELLED"].includes(r.status),
          ),
          (r) => r.status,
        ),
        reopenedReport: reEvaluationRfqs.map((r) => ({
          rfqId: r.id,
          rfqCode: r.rfqCode,
          title: r.title,
          status: r.status,
        })),
        cancelledReport: cancelledRfqs.map((r) => ({
          rfqId: r.id,
          rfqCode: r.rfqCode,
          title: r.title,
          department: r.requestingDept,
        })),
        metrics: {
          avgRfqDurationDays: cycleDays.length > 0 ? Math.round(average(cycleDays) * 10) / 10 : null,
          avgEvaluationDays: evalDays.length > 0 ? Math.round(average(evalDays) * 10) / 10 : null,
          avgAwardDays: awardDays.length > 0 ? Math.round(average(awardDays) * 10) / 10 : null,
        },
        byDepartment: bucketCount(rfqRows, (r) => r.requestingDept),
        byBuyer: bucketCount(rfqRows, (r) => r.createdBy?.name),
      },
      vendorPerformance: {
        metrics: {
          totalVendors: counts.vendors,
          activeVendors: activeVendorIds.size,
          avgWinRate:
            vendorPerformance.some((vendor) => vendor.winRate != null)
              ? Math.round(
                  (vendorPerformance.reduce((s, v) => s + (v.winRate ?? 0), 0) /
                    vendorPerformance.filter((vendor) => vendor.winRate != null).length) *
                    10,
                ) / 10
              : null,
          totalAwards: vendorPerformance.reduce((sum, vendor) => sum + vendor.rfqsWon, 0),
          responseRate: (() => {
            const invited = vendorPerformance.reduce((sum, vendor) => sum + vendor.rfqsInvited, 0);
            const participated = vendorPerformance.reduce((sum, vendor) => sum + vendor.rfqsParticipated, 0);
            return invited > 0 ? Math.round((participated / invited) * 1000) / 10 : null;
          })(),
        },
        leaderboard: {
          topVendors: topVendors.map((v, i) => ({ ...v, medal: i + 1 })),
          topPerformers: topPerformers.map((v, i) => ({ ...v, medal: i + 1 })),
          mostResponsive: mostResponsive.map((v, i) => ({ ...v, medal: i + 1 })),
        },
        scorecard: topN(vendorPerformance, 50),
      },
      savings: {
        summary: {
          totalBudget,
          totalAwarded: totalAwardedForSavings,
          totalSavings,
          savingsPercent,
          currency: savingsCurrencyMixed ? null : (singleSavingsCurrency?.currency ?? reportCurrency),
          currencyMixed: savingsCurrencyMixed,
          totalsByCurrency: savingsTotalsByCurrency,
        },
        byCategory: bucketSum(comparableSavingsItems, (s) => s.category, (s) => s.savings ?? 0),
        byDepartment: bucketSum(
          comparableSavingsItems,
          (s) => s.department,
          (s) => s.savings ?? 0,
        ),
        byRfq: savingsItems,
        byMonth: savingsByMonth,
        byYear: savingsByYear,
        items: savingsItems,
      },
      negotiation: {
        totalThreads: counts.negotiations,
        successRate:
          negotiations.length > 0
            ? Math.round(
                (negotiations.filter((n) => n.status === "CLOSED").length /
                  negotiations.length) *
                  1000,
              ) / 10
            : null,
        avgMessages:
          negotiations.length > 0
            ? Math.round(
                negotiations.reduce((s, n) => s + n._count.messages, 0) /
                  negotiations.length,
              )
            : null,
        history: topN(
          negotiations.map((n) => ({
            id: n.id,
            rfqCode: n.rfq.rfqCode,
            title: n.rfq.title,
            vendor: n.vendor.tradingName,
            status: n.status,
            messages: n._count.messages,
            createdAt: n.createdAt,
          })),
          30,
        ),
      },
      purchaseOrders: {
        total: counts.purchaseOrders,
        pendingApproval: poCountForStatuses(["PENDING_APPROVAL"]),
        approved: poCountForStatuses(["APPROVED"]),
        issued: poCountForStatuses(["ISSUED"]),
        acknowledged: poCountForStatuses(["ACKNOWLEDGED"]),
        delivered: poCountForStatuses(["DELIVERED"]),
        cancelled: poCountForStatuses(["CANCELLED"]),
        approvedValueByCurrency: poCurrencyGroups(approvedPoStatuses),
        openCommitmentByCurrency: poCurrencyGroups(openPoStatuses),
          averageApprovalDays: approvalDurations.length ? Math.round(average(approvalDurations) * 10) / 10 : null,
        records: topN(poRows, 100),
      },
      awards: {
        summary: {
          totalAwards: exactAwardedCount,
          awardValue: awardedTotal.value,
          valueByCurrency: awardedTotalsByCurrency,
          awardSuccessRate: (() => {
            const finished = exactAwardedCount + exactCancelledCount;
            return finished > 0
              ? Math.round((exactAwardedCount / finished) * 1000) / 10
              : null;
          })(),
          currency: reportCurrency,
          currencyMixed,
        },
        byVendor: bucketSum(
          awardedRfqs,
          (r) => r.awardedVendor?.tradingName ?? "Unassigned",
          (r) => toNumber(r.awardedAmount),
        ),
        byCategory: bucketSum(
          awardedRfqs,
          (r) => r.category,
          (r) => toNumber(r.awardedAmount),
        ),
        byBuyer: bucketSum(
          awardedRfqs,
          (r) => r.createdBy?.name ?? "Unknown",
          (r) => toNumber(r.awardedAmount),
        ),
        trends: buildMonthlyTrend(
          awardedRfqs
            .filter((r) => r.awardedAt)
            .map((r) => ({
              date: r.awardedAt!,
              value: toNumber(r.awardedAmount),
              currency: r.currency || "INR",
            })),
        ),
      },
      spend: {
        byVendor: bucketSum(
          spendTransactions,
          (tx) => tx.purchaseOrder?.vendor?.tradingName ?? tx.rfq?.awardedVendor?.tradingName ?? "Unknown",
          (tx) => toNumber(tx.amount),
        ),
        byCategory: bucketSum(
          spendTransactions,
          (tx) => tx.category ?? tx.purchaseOrder?.rfq?.category ?? tx.rfq?.category ?? "Unknown",
          (tx) => toNumber(tx.amount),
        ),
        byDepartment: bucketSum(
          spendTransactions,
          (tx) => tx.department ?? tx.purchaseOrder?.rfq?.requestingDept ?? tx.rfq?.requestingDept ?? "Unknown",
          (tx) => toNumber(tx.amount),
        ),
        byLocation: bucketSum(
          awardedRfqs,
          (r) => r.deliveryLocation ?? "Unspecified",
          (r) => toNumber(r.awardedAmount),
        ),
        byMonth: spendByMonth,
        byYear: spendByYear,
        byRfq: spendItems,
        topVendors: topN(bucketSum(
          spendTransactions,
          (tx) => tx.purchaseOrder?.vendor?.tradingName ?? tx.rfq?.awardedVendor?.tradingName ?? "Unknown",
          (tx) => toNumber(tx.amount),
        )),
        topCategories: topN(bucketSum(spendTransactions, (tx) => tx.category ?? tx.purchaseOrder?.rfq?.category ?? tx.rfq?.category, (tx) => toNumber(tx.amount))),
        topDepartments: topN(bucketSum(spendTransactions, (tx) => tx.department ?? tx.purchaseOrder?.rfq?.requestingDept ?? tx.rfq?.requestingDept, (tx) => toNumber(tx.amount))),
      },
      compliance: {
        auditTrailCount: counts.auditLogs,
        reopenedCount: reEvaluationRfqs.length,
        approvalPendingCount: rfqRows.filter((r) => rfqNeedsDecision(r)).length,
        recentAudit: topN(
          auditLogs.map((log) => ({
            id: log.id,
            action: log.action,
            entityType: log.entityType,
            description: log.description,
            performedBy: log.performedBy?.name,
            occurredAt: log.occurredAt,
          })),
          30,
        ),
        reopenedRfqs: reEvaluationRfqs.map((r) => ({
          rfqCode: r.rfqCode,
          title: r.title,
        })),
      },
      team: {
        buyerPerformance: topN(teamPerformance, 20),
      },
      widgets: {
        rfqsClosingToday: rfqRows.filter(
          (r) =>
            isBiddingOpen(r.status) && isClosingToday(r.submissionDeadline),
        ).length,
        pendingEvaluations: rfqRows.filter((r) =>
          isPendingEvaluation(r.status),
        ).length,
        pendingAwards: rfqRows.filter((r) => isPendingAward(r.status)).length,
        awaitingVendorResponses: rfqRows.filter(
          (r) =>
            r.status === "OPEN" &&
            (r.quotations?.length ?? 0) < (r._count.invitedVendors ?? 0),
        ).length,
        pendingApprovals: rfqRows.filter((r) => rfqNeedsDecision(r)).length,
        overdueRfqs: agingRfqs.filter((r) => r.overdue).length,
        generatedAt: today.toISOString(),
      },
    };
  }

  async getVendorReport(params: ReportQueryDtoType, actor: JWTPayload) {
    assertVendor(actor);
    const vendorId = actor.vendorId!;
    const { invitations, quotations, rankings, purchaseOrders, negotiations, spendTransactions, counts } =
      await reportsRepository.fetchVendorDataset(vendorId, params);
    const vendorTruncatedSources = [
      { name: "Invitations", total: counts.invitations, limit: 500 },
      { name: "Quotations", total: counts.quotations, limit: 500 },
      { name: "Rankings", total: counts.rankings, limit: 500 },
      { name: "Purchase orders", total: counts.purchaseOrders, limit: 500 },
      { name: "Negotiations", total: counts.negotiations, limit: 500 },
      { name: "Budget spend entries", total: counts.spendTransactions, limit: 500 },
    ].filter((source) => source.total > source.limit).map(({ name, total, limit }) => ({ name, total, loaded: limit }));

    const rfqRows = invitations.map((inv) => ({
      ...inv.rfq,
      invitedAt: inv.invitedAt,
      firstViewedAt: inv.firstViewedAt,
    }));

    const participated = quotations.filter((q) =>
      ["SUBMITTED", "REVISED"].includes(q.status),
    );
    const won = rankings.filter((r) => r.rfq.awardedVendorId === vendorId);
    const lost = rankings.filter(
      (r) =>
        r.rfq.awardedVendorId &&
        r.rfq.awardedVendorId !== vendorId &&
        ["AWARDED", "CONTRACTING", "COMPLETED"].includes(r.rfq.status),
    );

    const publicRankings = rankings.filter(
      (r) => r.rfq.leaderboardEnabled !== false,
    );

    const totalAwardedValue = won.reduce(
      (sum, r) => sum + toNumber(r.rfq.awardedAmount),
      0,
    );
    const ledgerSpendTotal = sumLedgerSpend(spendTransactions);
    const ledgerByPo = spendByPoMap(spendTransactions);
    const countablePos = purchaseOrders.filter((po) => isCountablePo(po.status));
    const hasLedgerSpend = spendTransactions.length > 0;
    const poValue = hasLedgerSpend
      ? ledgerSpendTotal
          : countablePos.reduce(
          (sum, po) => sum + toNumber(po.netPayableAmount),
          0,
        );

    const rankValues = publicRankings
      .map((r) => r.rankPosition)
      .filter((v): v is number => v != null);

    const responseHours = invitations
      .map((inv) => {
        const quote = quotations.find((q) => q.rfqId === inv.rfq.id);
        if (!quote?.submittedAt) return null;
        return (
          (new Date(quote.submittedAt).getTime() -
            new Date(inv.invitedAt).getTime()) /
          (1000 * 60 * 60)
        );
      })
      .filter((v): v is number => v != null && v >= 0);

    const winRate =
      participated.length > 0
        ? Math.round((won.length / participated.length) * 1000) / 10
            : null;
    const responseRate =
      invitations.length > 0
        ? Math.round((participated.length / invitations.length) * 1000) / 10
        : null;
    const awardedCurrencies = [
      ...new Set(won.map((r) => r.rfq.currency || "INR")),
    ];
    const reportCurrency =
      awardedCurrencies.length === 1 ? awardedCurrencies[0] : "INR";
    const currencyMixed = awardedCurrencies.length > 1;

    return {
      period: {
        fromDate: params.fromDate ?? null,
        toDate: params.toDate ?? null,
      },
      dataQuality: { partial: vendorTruncatedSources.length > 0, truncatedSources: vendorTruncatedSources },
      executive: {
        kpis: {
          rfqsInvited: invitations.length,
          rfqsParticipated: participated.length,
          rfqsWon: won.length,
          rfqsLost: lost.length,
          winRate,
          responseRate,
          totalAwardedValue: roundMoney(totalAwardedValue),
          poValue: roundMoney(poValue),
          currency: reportCurrency,
          currencyMixed,
          averageRanking:
            rankValues.length > 0
              ? Math.round(average(rankValues) * 10) / 10
              : null,
          avgResponseHours:
            responseHours.length > 0
              ? Math.round(average(responseHours))
              : null,
        },
        charts: {
          invitationsByStatus: bucketCount(rfqRows, (r) => r.status),
          invitationsByCategory: bucketCount(rfqRows, (r) => r.category),
          outcomes: bucketCount(rankings, (r) => r.status),
          monthlyParticipation: buildMonthlyTrend(
            participated.map((q) => ({
              date: q.submittedAt ?? q.createdAt,
              value: 1,
            })),
          ),
          monthlyAwards: buildMonthlyTrend(
            won
              .filter((r) => r.rfq.awardedAt)
              .map((r) => ({
                date: r.rfq.awardedAt!,
                value: toNumber(r.rfq.awardedAmount),
              })),
          ),
        },
      },
      performance: {
        metrics: {
          rfqsInvited: invitations.length,
          rfqsParticipated: participated.length,
          rfqsWon: won.length,
          rfqsLost: lost.length,
          winRate,
          responseRate,
          averageRanking:
            rankValues.length > 0
              ? Math.round(average(rankValues) * 10) / 10
              : null,
        },
        awardHistory: topN(
          won.map((r) => ({
            rfqCode: r.rfq.rfqCode,
            title: r.rfq.title,
            category: r.rfq.category,
            rank: r.rankPosition,
            rankLabel: r.rankLabel,
            awardedAmount: toNumber(r.rfq.awardedAmount),
            awardedAt: r.rfq.awardedAt,
            currency: r.rfq.currency,
          })),
          30,
        ),
        rankingHistory: topN(
          publicRankings.map((r) => ({
            rfqCode: r.rfq.rfqCode,
            title: r.rfq.title,
            rank: r.rankPosition,
            rankLabel: r.rankLabel,
            status: r.status,
            publishedAt: r.publishedAt,
          })),
          30,
        ),
      },
      savings: {
        note: "Vendor-side savings reflect competitive positioning vs. award value on won RFQs.",
        wonDeals: won.map((r) => {
          const quoted = toNumber(r.quotedAmount);
          const awarded = toNumber(r.rfq.awardedAmount);
          return {
            rfqCode: r.rfq.rfqCode,
            title: r.rfq.title,
            quotedAmount: quoted,
            awardedAmount: awarded,
            delta: quoted - awarded,
          };
        }),
      },
      negotiation: {
        totalThreads: negotiations.length,
        successRate:
          negotiations.length > 0
            ? Math.round(
                (negotiations.filter((n) => n.status === "CLOSED").length /
                  negotiations.length) *
                  1000,
              ) / 10
            : 0,
        history: topN(
          negotiations.map((n) => ({
            rfqCode: n.rfq.rfqCode,
            title: n.rfq.title,
            status: n.status,
            messages: n._count.messages,
            createdAt: n.createdAt,
          })),
          20,
        ),
      },
      spend: {
        byCategory: bucketSum(
          spendTransactions,
          (tx) => tx.category ?? tx.purchaseOrder?.rfq?.category ?? "Unknown",
          (tx) => toNumber(tx.amount),
        ),
        byMonth: buildMonthlyTrend(
          spendTransactions.map((tx) => ({ date: tx.occurredAt, value: toNumber(tx.amount) })),
        ),
        purchaseOrders: topN(
          countablePos.map((po) => ({
            poCode: po.poCode,
            amount: poSpendAmount(po, ledgerByPo),
            status: po.status,
            rfqCode: po.rfq?.rfqCode ?? "—",
            issuedAt: po.issuedAt,
            currency: po.rfq?.currency ?? "INR",
          })),
          20,
        ),
      },
      widgets: {
        openInvitations: rfqRows.filter((r) => r.status === "OPEN").length,
        pendingEvaluations: rfqRows.filter((r) =>
          isPendingEvaluation(r.status),
        ).length,
        activeNegotiations: negotiations.filter((n) => n.status === "OPEN").length,
        closingToday: rfqRows.filter(
          (r) =>
            isBiddingOpen(r.status) && isClosingToday(r.submissionDeadline),
        ).length,
        generatedAt: new Date().toISOString(),
      },
    };
  }
}

export const reportsService = new ReportsService();
