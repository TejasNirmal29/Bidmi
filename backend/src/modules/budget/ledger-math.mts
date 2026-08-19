import type { Decimalish } from "@/modules/shared/lib/decimalish.mts";

export type BudgetLineBalances = {
  planned: number;
  committed: number;
  spent: number;
  available: number;
};

function toNumber(value: Decimalish) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function roundToCents(value: number) {
  return Math.round(value * 100) / 100;
}

export function computeLineBalances(
  planned: number,
  transactions: Array<{ type: string; amount: Decimalish }>,
): BudgetLineBalances {
  let commitTotal = 0;
  let releaseTotal = 0;
  let spendTotal = 0;
  for (const row of transactions) {
    const amount = toNumber(row.amount);
    if (row.type === "COMMIT") commitTotal += amount;
    if (row.type === "RELEASE") releaseTotal += amount;
    if (row.type === "SPEND") spendTotal += amount;
  }
  const plannedRounded = roundToCents(planned);
  const committed = Math.max(0, roundToCents(commitTotal - releaseTotal - spendTotal));
  const spent = roundToCents(spendTotal);
  const available = roundToCents(plannedRounded - committed - spent);
  return {
    planned: plannedRounded,
    committed,
    spent,
    available,
  };
}
