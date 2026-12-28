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
  items: Array<{ date: Date | string; value: number }>,
) {
  const buckets: Record<string, number> = {};
  for (const item of items) {
    const key = monthKey(item.date);
    buckets[key] = (buckets[key] ?? 0) + item.value;
  }
  return Object.entries(buckets)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => ({ name: monthLabel(key), value: Math.round(value) }));
}

type SpendTransactionRow = {
  amount: import("@/modules/shared/lib/decimalish.mts").Decimalish;
  occurredAt: Date;
  department?: string | null;
  category?: string | null;
  rfqId?: string | null;
  purchaseOrderId?: string | null;
  purchaseOrder?: {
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
  const buckets: Record<
    string,
    {
      value: number;
      budgetAmount: number;
      awardedAmount: number;
      spend: number;
      count: number;
    }
  > = {};
  for (const item of items) {
    if (!item.date) continue;
    const key = keyFn(item.date);
    if (!buckets[key]) {
      buckets[key] = {
        value: 0,
        budgetAmount: 0,
        awardedAmount: 0,
        spend: 0,
        count: 0,
      };
    }
    buckets[key].value += valueFn(item);
    buckets[key].budgetAmount += extraFns?.budgetAmount?.(item) ?? 0;
    buckets[key].awardedAmount += extraFns?.awardedAmount?.(item) ?? 0;
    buckets[key].spend += extraFns?.spend?.(item) ?? 0;
    buckets[key].count += 1;
  }
  return Object.entries(buckets)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, bucket]) => ({
      key,
      name: labelFn(key),
      value: Math.round(bucket.value),
      budgetAmount: Math.round(bucket.budgetAmount),
      awardedAmount: Math.round(bucket.awardedAmount),
      spend: Math.round(bucket.spend),
      rfqCount: bucket.count,
      savingsPercent:
        bucket.budgetAmount > 0
          ? Math.round((bucket.value / bucket.budgetAmount) * 1000) / 10
          : 0,
    }));
}

class ReportsService {
  async getBuyerReport(params: ReportQueryDtoType, actor: JWTPayload) {
    assertBuyer(actor);
    const { rfqs, vendors, auditLogs, negotiations, purchaseOrders, spendTransactions } =
      await reportsRepository.fetchBuyerDataset(params);

    const rfqRows = rfqs as BuyerRfqRow[];
    const ledgerSpendTotal = sumLedgerSpend(spendTransactions);
    const ledgerByRfq = spendByRfqMap(spendTransactions);
    const ledgerByPo = spendByPoMap(spendTransactions);
    const hasLedgerSpend = ledgerSpendTotal > 0;
    const awardedRfqs = rfqRows.filter((r) =>
      ["AWARDED", "CONTRACTING", "COMPLETED"].includes(r.status),
    );
    const cancelledRfqs = rfqRows.filter((r) => r.status === "CANCELLED");
    const activeRfqs = rfqRows.filter((r) => isActiveRfq(r.status));
    const countablePos = purchaseOrders.filter((po) => isCountablePo(po.status));

    const awardedCurrencies = [
      ...new Set(awardedRfqs.map((r) => r.currency || "INR")),
    ];
    const reportCurrency =
      awardedCurrencies.length === 1 ? awardedCurrencies[0] : "INR";
    const currencyMixed = awardedCurrencies.length > 1;

    const totalSpend = awardedRfqs.reduce(
      (sum, r) => sum + toNumber(r.awardedAmount),
      0,
    );
    const poSpend = hasLedgerSpend
      ? ledgerSpendTotal
      : countablePos.reduce(
          (sum, po) => sum + toNumber(po.netPayableAmount),
          0,
        );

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

    const totalSavings = savingsItems.reduce((sum, s) => sum + s.savings, 0);
    const totalBudget = savingsItems.reduce((sum, s) => sum + s.budgetAmount, 0);
    const totalAwardedForSavings = savingsItems.reduce(
      (sum, s) => sum + s.awardedAmount,
      0,
    );
    const savingsPercent =
      totalBudget > 0
        ? Math.round((totalSavings / totalBudget) * 1000) / 10
        : 0;

    const savingsByMonth = buildPeriodBreakdown(
      savingsItems,
      monthKey,
      monthLabel,
      (s) => s.savings,
      {
        budgetAmount: (s) => s.budgetAmount,
        awardedAmount: (s) => s.awardedAmount,
      },
    );
    const savingsByYear = buildPeriodBreakdown(
      savingsItems,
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
        const poTotal = (r.purchaseOrders ?? [])
          .filter((po) => isCountablePo(po.status))
          .reduce((sum, po) => sum + toNumber(po.netPayableAmount), 0);
        const spend =
          ledgerSpend > 0
            ? ledgerSpend
            : poTotal > 0
              ? poTotal
              : toNumber(r.awardedAmount);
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
      .filter((row) => row.spend > 0);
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
      (v) => new Date(v.createdAt) >= newVendorSince,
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
        awardedValue: number;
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
            awardedValue: 0,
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
          stat.awardedValue += toNumber(rfq.awardedAmount);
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

    const vendorPerformance = Object.values(vendorStats).map((v) => ({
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
          : 0,
      responseRate:
        v.invited > 0
          ? Math.round((v.participated / v.invited) * 1000) / 10
          : 0,
      averageRanking:
        v.rankCount > 0
          ? Math.round((v.rankSum / v.rankCount) * 10) / 10
          : null,
      averageResponseHours:
        v.responseTimes.length > 0 ? Math.round(average(v.responseTimes)) : null,
      totalAwardedValue: Math.round(v.awardedValue),
    }));

    const topVendors = topN(
      [...vendorPerformance].sort((a, b) => b.totalAwardedValue - a.totalAwardedValue),
    );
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
      { buyerId: string; name: string; rfqsManaged: number; rfqsAwarded: number; savings: number; cycleDays: number[] }
    > = {};
    for (const rfq of rfqRows) {
      if (!buyerStats[rfq.createdById]) {
        buyerStats[rfq.createdById] = {
          buyerId: rfq.createdById,
          name: rfq.createdBy?.name ?? "Unknown",
          rfqsManaged: 0,
          rfqsAwarded: 0,
          savings: 0,
          cycleDays: [],
        };
      }
      const stat = buyerStats[rfq.createdById];
      stat.rfqsManaged += 1;
      if (["AWARDED", "CONTRACTING", "COMPLETED"].includes(rfq.status)) {
        stat.rfqsAwarded += 1;
        const saving = savingsItems.find((s) => s.rfqId === rfq.id);
        stat.savings += saving?.savings ?? 0;
        const cycle = daysBetween(rfq.createdAt, rfq.awardedAt);
        if (cycle != null) stat.cycleDays.push(cycle);
      }
    }

    const teamPerformance = Object.values(buyerStats).map((b) => ({
      ...b,
      avgCycleDays:
        b.cycleDays.length > 0
          ? Math.round(average(b.cycleDays) * 10) / 10
          : null,
      savingsGenerated: Math.round(b.savings),
    }));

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
      executive: {
        kpis: {
          totalRfqs: rfqRows.length,
          activeRfqs: activeRfqs.length,
          awardedRfqs: awardedRfqs.length,
          cancelledRfqs: cancelledRfqs.length,
          totalSpend: Math.round(totalSpend),
          poSpend: Math.round(poSpend),
          savingsAchieved: Math.round(totalSavings),
          savingsPercent,
          currency: reportCurrency,
          currencyMixed,
          activeVendors: activeVendorIds.size,
          newVendors,
          newVendorsHint: periodStart ? "in selected period" : "last 30 days",
          avgRfqCycleDays: Math.round(average(cycleDays) * 10) / 10,
          pendingApprovals: rfqRows.filter((r) => rfqNeedsDecision(r)).length,
        },
        charts: {
          monthlySpend: buildMonthlyTrend(
            awardedRfqs.map((r) => ({
              date: periodDate(r.awardedAt, r.publishedAt, r.createdAt) ?? r.createdAt,
              value: toNumber(r.awardedAmount),
            })),
          ),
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
              .map((s) => ({ date: s.date as Date | string, value: s.savings })),
          ),
          categorySpend: bucketSum(
            savingsItems,
            (s) => s.category,
            (s) => s.awardedAmount,
          ),
        },
      },
      rfq: {
        statusReport: bucketCount(rfqRows, (r) => r.status),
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
          avgRfqDurationDays: Math.round(average(cycleDays) * 10) / 10,
          avgEvaluationDays: Math.round(average(evalDays) * 10) / 10,
          avgAwardDays: Math.round(average(awardDays) * 10) / 10,
        },
        byDepartment: bucketCount(rfqRows, (r) => r.requestingDept),
        byBuyer: bucketCount(rfqRows, (r) => r.createdBy?.name),
      },
      vendorPerformance: {
        metrics: {
          totalVendors: vendors.length,
          activeVendors: activeVendorIds.size,
          avgWinRate:
            vendorPerformance.length > 0
              ? Math.round(
                  (vendorPerformance.reduce((s, v) => s + v.winRate, 0) /
                    vendorPerformance.length) *
                    10,
                ) / 10
              : 0,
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
          totalBudget: Math.round(totalBudget),
          totalAwarded: Math.round(totalAwardedForSavings),
          totalSavings: Math.round(totalSavings),
          savingsPercent,
          currency: reportCurrency,
          currencyMixed,
        },
        byCategory: bucketSum(savingsItems, (s) => s.category, (s) => s.savings),
        byDepartment: bucketSum(
          savingsItems,
          (s) => s.department,
          (s) => s.savings,
        ),
        byRfq: savingsItems,
        byMonth: savingsByMonth,
        byYear: savingsByYear,
        items: savingsItems,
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
        avgMessages:
          negotiations.length > 0
            ? Math.round(
                negotiations.reduce((s, n) => s + n._count.messages, 0) /
                  negotiations.length,
              )
            : 0,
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
      awards: {
        summary: {
          totalAwards: awardedRfqs.length,
          awardValue: Math.round(totalSpend),
          awardSuccessRate: (() => {
            const finished = awardedRfqs.length + cancelledRfqs.length;
            return finished > 0
              ? Math.round((awardedRfqs.length / finished) * 1000) / 10
              : 0;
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
            })),
        ),
      },
      spend: {
        byVendor: hasLedgerSpend
          ? bucketSum(
              spendTransactions,
              (tx) =>
                tx.purchaseOrder?.vendor?.tradingName ??
                tx.rfq?.awardedVendor?.tradingName ??
                "Unknown",
              (tx) => toNumber(tx.amount),
            )
          : countablePos.length
            ? bucketSum(
                countablePos,
                (po) => po.vendor?.tradingName ?? "Unknown",
                (po) => toNumber(po.netPayableAmount),
              )
            : bucketSum(
                awardedRfqs,
                (r) => r.awardedVendor?.tradingName ?? "Unassigned",
                (r) => toNumber(r.awardedAmount),
              ),
        byCategory: hasLedgerSpend
          ? bucketSum(
              spendTransactions,
              (tx) =>
                tx.category ??
                tx.purchaseOrder?.rfq?.category ??
                tx.rfq?.category ??
                "Unknown",
              (tx) => toNumber(tx.amount),
            )
          : countablePos.length
            ? bucketSum(
                countablePos,
                (po) => po.rfq?.category ?? "Unknown",
                (po) => toNumber(po.netPayableAmount),
              )
            : bucketSum(
                awardedRfqs,
                (r) => r.category,
                (r) => toNumber(r.awardedAmount),
              ),
        byDepartment: hasLedgerSpend
          ? bucketSum(
              spendTransactions,
              (tx) =>
                tx.department ??
                tx.purchaseOrder?.rfq?.requestingDept ??
                tx.rfq?.requestingDept ??
                "Unknown",
              (tx) => toNumber(tx.amount),
            )
          : countablePos.length
            ? bucketSum(
                countablePos,
                (po) => po.rfq?.requestingDept ?? "Unknown",
                (po) => toNumber(po.netPayableAmount),
              )
            : bucketSum(
                awardedRfqs,
                (r) => r.requestingDept,
                (r) => toNumber(r.awardedAmount),
              ),
        byLocation: bucketSum(
          awardedRfqs,
          (r) => r.deliveryLocation ?? "Unspecified",
          (r) => toNumber(r.awardedAmount),
        ),
        byMonth: spendByMonth,
        byYear: spendByYear,
        byRfq: spendItems,
        topVendors: topN(
          hasLedgerSpend
            ? bucketSum(
                spendTransactions,
                (tx) =>
                  tx.purchaseOrder?.vendor?.tradingName ??
                  tx.rfq?.awardedVendor?.tradingName ??
                  "Unknown",
                (tx) => toNumber(tx.amount),
              )
            : countablePos.length
              ? bucketSum(
                  countablePos,
                  (po) => po.vendor?.tradingName ?? "Unknown",
                  (po) => toNumber(po.netPayableAmount),
                )
              : bucketSum(
                  awardedRfqs,
                  (r) => r.awardedVendor?.tradingName ?? "Unassigned",
                  (r) => toNumber(r.awardedAmount),
                ),
        ),
        topCategories: topN(
          bucketSum(awardedRfqs, (r) => r.category, (r) => toNumber(r.awardedAmount)),
        ),
        topDepartments: topN(
          bucketSum(
            awardedRfqs,
            (r) => r.requestingDept,
            (r) => toNumber(r.awardedAmount),
          ),
        ),
      },
      compliance: {
        auditTrailCount: actor.buyerPermission === "PROCUREMENT_ADMIN" ? auditLogs.length : 0,
        reopenedCount: reEvaluationRfqs.length,
        approvalPendingCount: rfqRows.filter((r) => rfqNeedsDecision(r)).length,
        recentAudit: actor.buyerPermission === "PROCUREMENT_ADMIN"
          ? topN(
              auditLogs.map((log) => ({
                id: log.id,
                action: log.action,
                entityType: log.entityType,
                description: log.description,
                performedBy: log.performedBy?.name,
                occurredAt: log.occurredAt,
              })),
              30,
            )
          : [],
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
    const { invitations, quotations, rankings, purchaseOrders, negotiations, spendTransactions } =
      await reportsRepository.fetchVendorDataset(vendorId, params);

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
    const countablePos = purchaseOrders.filter((po) => isCountablePo(po.status));
    const ledgerSpendTotal = sumLedgerSpend(spendTransactions);
    const ledgerByPo = spendByPoMap(spendTransactions);
    const hasLedgerSpend = ledgerSpendTotal > 0;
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
        : 0;
    const responseRate =
      invitations.length > 0
        ? Math.round((participated.length / invitations.length) * 1000) / 10
        : 0;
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
      executive: {
        kpis: {
          rfqsInvited: invitations.length,
          rfqsParticipated: participated.length,
          rfqsWon: won.length,
          rfqsLost: lost.length,
          winRate,
          responseRate,
          totalAwardedValue: Math.round(totalAwardedValue),
          poValue: Math.round(poValue),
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
        byCategory: hasLedgerSpend
          ? bucketSum(
              spendTransactions,
              (tx) =>
                tx.category ??
                tx.purchaseOrder?.rfq?.category ??
                "Unknown",
              (tx) => toNumber(tx.amount),
            )
          : bucketSum(
              (countablePos.length
                ? countablePos.map((po) => ({
                    category: po.rfq?.category ?? "Unknown",
                    amount: toNumber(po.netPayableAmount),
                  }))
                : won.map((r) => ({
                    category: r.rfq.category,
                    amount: toNumber(r.rfq.awardedAmount),
                  }))),
              (item) => item.category,
              (item) => item.amount,
            ),
        byMonth: buildMonthlyTrend(
          hasLedgerSpend
            ? spendTransactions.map((tx) => ({
                date: tx.occurredAt,
                value: toNumber(tx.amount),
              }))
            : countablePos.length
              ? countablePos
                  .filter((po) => po.issuedAt)
                  .map((po) => ({
                    date: po.issuedAt!,
                    value: toNumber(po.netPayableAmount),
                  }))
              : won
                  .filter((r) => r.rfq.awardedAt)
                  .map((r) => ({
                    date: r.rfq.awardedAt!,
                    value: toNumber(r.rfq.awardedAmount),
                  })),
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
