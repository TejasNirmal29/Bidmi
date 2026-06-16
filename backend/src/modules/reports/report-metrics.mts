const ACTIVE_RFQ_STATUSES = new Set([
  "PUBLISHED",
  "CLARIFICATION",
  "OPEN",
  "CLOSED",
  "EVALUATION",
  "NEGOTIATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "RE_EVALUATION",
]);

const PENDING_APPROVAL_STATUSES = new Set([
  "EVALUATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "RE_EVALUATION",
]);

export function toNumber(value: unknown): number {
  if (value == null) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function daysBetween(start?: Date | string | null, end?: Date | string | null) {
  if (!start || !end) return null;
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (ms < 0) return null;
  return Math.round(ms / (1000 * 60 * 60 * 24));
}

export function average(values: number[]) {
  if (!values.length) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

export function monthKey(date: Date | string) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function monthLabel(key: string) {
  const [year, month] = key.split("-");
  const names = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${names[Number(month) - 1]} ${year}`;
}

export function bucketCount<T>(
  items: T[],
  keyFn: (item: T) => string | null | undefined,
) {
  const buckets: Record<string, number> = {};
  for (const item of items) {
    const key = keyFn(item);
    if (!key) continue;
    buckets[key] = (buckets[key] ?? 0) + 1;
  }
  return Object.entries(buckets)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);
}

export function bucketSum<T>(
  items: T[],
  keyFn: (item: T) => string | null | undefined,
  valueFn: (item: T) => number,
) {
  const buckets: Record<string, number> = {};
  for (const item of items) {
    const key = keyFn(item);
    if (!key) continue;
    buckets[key] = (buckets[key] ?? 0) + valueFn(item);
  }
  return Object.entries(buckets)
    .map(([name, value]) => ({ name, value: Math.round(value) }))
    .sort((a, b) => b.value - a.value);
}

export function topN<T>(items: T[], n = 10) {
  return items.slice(0, n);
}

export function isActiveRfq(status: string) {
  return ACTIVE_RFQ_STATUSES.has(status);
}

export function isPendingApproval(status: string) {
  return PENDING_APPROVAL_STATUSES.has(status);
}

export function estimateBudgetAmount(rfq: {
  quotations?: Array<{ grandTotal: unknown }>;
  bidRankings?: Array<{ quotedAmount: unknown }>;
  awardedAmount?: unknown;
}) {
  const quoteTotals = (rfq.quotations ?? []).map((q) => toNumber(q.grandTotal));
  const rankingTotals = (rfq.bidRankings ?? []).map((r) =>
    toNumber(r.quotedAmount),
  );
  const candidates = [...quoteTotals, ...rankingTotals].filter((v) => v > 0);
  if (!candidates.length) return toNumber(rfq.awardedAmount);
  return Math.max(...candidates);
}

export function computeSavings(budgetAmount: number, awardedAmount: number) {
  const savings = budgetAmount - awardedAmount;
  const savingsPercent =
    budgetAmount > 0 ? Math.round((savings / budgetAmount) * 1000) / 10 : 0;
  return { budgetAmount, awardedAmount, savings, savingsPercent };
}

export function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export function endOfToday() {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d;
}

export function isSameDay(a?: Date | string | null, b?: Date | string | null) {
  if (!a || !b) return false;
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

export function isClosingToday(deadline?: Date | string | null) {
  if (!deadline) return false;
  return isSameDay(deadline, new Date());
}

export function isOverdue(deadline?: Date | string | null, status?: string) {
  if (!deadline || !status) return false;
  if (!["OPEN", "PUBLISHED", "CLARIFICATION"].includes(status)) return false;
  return new Date(deadline) < new Date();
}
