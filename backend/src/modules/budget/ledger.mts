import type { Decimalish } from "@/modules/shared/lib/decimalish.mts";
import { prisma } from "@/lib/prisma.mts";
import {
  computeLineBalances,
  type BudgetLineBalances,
} from "./ledger-math.mts";

export type { BudgetLineBalances } from "./ledger-math.mts";
export { computeLineBalances } from "./ledger-math.mts";

export type ResolvedBudgetLine = {
  budgetLineId: string;
  budgetId: string;
  department: string;
  category: string;
  year: number;
  month: number;
  currency: string;
  planned: number;
  balances: BudgetLineBalances;
};

function toNumber(value: Decimalish) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function roundToCents(value: number) {
  return Math.round(value * 100) / 100;
}

async function findBudgetWithLine(input: {
  department: string;
  category: string;
  year: number;
  month: number;
}) {
  const tryMonth = input.month > 0 ? input.month : 0;
  const budgets = await prisma.departmentBudget.findMany({
    where: {
      department: { equals: input.department, mode: "insensitive" },
      year: input.year,
      month: { in: tryMonth > 0 ? [tryMonth, 0] : [0] },
    },
    include: { lines: true },
    orderBy: { month: "desc" },
  });
  for (const budget of budgets) {
    const line = budget.lines.find(
      (row) => row.category.toLowerCase() === input.category.toLowerCase(),
    );
    if (line) {
      return { budget, line };
    }
  }
  return null;
}

async function loadLineBalances(budgetLineId: string): Promise<ResolvedBudgetLine | null> {
  const line = await prisma.departmentBudgetLine.findUnique({
    where: { id: budgetLineId },
    include: { budget: true, transactions: true },
  });
  if (!line) return null;
  const planned = toNumber(line.amount);
  const balances = computeLineBalances(planned, line.transactions);
  return {
    budgetLineId: line.id,
    budgetId: line.budgetId,
    department: line.budget.department,
    category: line.category,
    year: line.budget.year,
    month: line.budget.month,
    currency: line.budget.currency,
    planned,
    balances,
  };
}

export async function resolveBudgetLine(input: {
  department: string;
  category: string;
  year: number;
  month?: number;
  budgetLineId?: string | null;
}) {
  if (input.budgetLineId) {
    return loadLineBalances(input.budgetLineId);
  }
  const match = await findBudgetWithLine({
    department: input.department,
    category: input.category,
    year: input.year,
    month: input.month ?? 0,
  });
  if (!match) return null;
  const planned = toNumber(match.line.amount);
  const transactions = await prisma.budgetTransaction.findMany({
    where: { budgetLineId: match.line.id },
  });
  const balances = computeLineBalances(planned, transactions);
  return {
    budgetLineId: match.line.id,
    budgetId: match.budget.id,
    department: match.budget.department,
    category: match.line.category,
    year: match.budget.year,
    month: match.budget.month,
    currency: match.budget.currency,
    planned,
    balances,
  } satisfies ResolvedBudgetLine;
}

export async function resolveBudgetLineForPo(po: {
  id: string;
  netPayableAmount: Decimalish;
  budgetLineId?: string | null;
  issuedAt?: Date | null;
  deliveredAt?: Date | null;
  rfq?: {
    id: string;
    requestingDept: string;
    category: string;
    currency?: string | null;
  } | null;
  legacyBudget?: {
    department: string;
    category: string;
    year: number;
    month?: number;
    budgetLineId?: string;
  };
}) {
  const amount = roundToCents(toNumber(po.netPayableAmount));
  let resolved: ResolvedBudgetLine | null = null;

  if (po.budgetLineId) {
    resolved = await loadLineBalances(po.budgetLineId);
  } else if (po.legacyBudget) {
    resolved = await resolveBudgetLine({
      department: po.legacyBudget.department,
      category: po.legacyBudget.category,
      year: po.legacyBudget.year,
      month: po.legacyBudget.month,
      budgetLineId: po.legacyBudget.budgetLineId,
    });
  } else if (po.rfq) {
    const when = po.issuedAt ?? po.deliveredAt ?? new Date();
    resolved = await resolveBudgetLine({
      department: po.rfq.requestingDept,
      category: po.rfq.category,
      year: when.getFullYear(),
      month: when.getMonth() + 1,
    });
  }

  const transactions = await prisma.budgetTransaction.findMany({
    where: { purchaseOrderId: po.id },
    orderBy: { occurredAt: "asc" },
  });

  const hasCommit = transactions.some((row) => row.type === "COMMIT");
  const hasSpend = transactions.some((row) => row.type === "SPEND");
  const committedAmount = transactions
    .filter((row) => row.type === "COMMIT")
    .reduce((sum, row) => sum + toNumber(row.amount), 0);

  return {
    amount,
    matched: Boolean(resolved),
    overBudget: resolved ? resolved.balances.available < amount : false,
    line: resolved,
    status: hasSpend ? "SPENT" : hasCommit ? "COMMITTED" : "NONE",
    committedAmount: roundToCents(committedAmount),
    transactions: transactions.map((row) => ({
      id: row.id,
      type: row.type,
      amount: toNumber(row.amount),
      note: row.note,
      occurredAt: row.occurredAt,
    })),
  };
}

export async function listTransactionsForBudgetYear(
  department: string,
  year: number,
  limit = 100,
) {
  return prisma.budgetTransaction.findMany({
    where: {
      department: { equals: department, mode: "insensitive" },
      year,
    },
    include: {
      purchaseOrder: { select: { id: true, poCode: true } },
      rfq: { select: { id: true, rfqCode: true, title: true } },
      performedBy: { select: { id: true, name: true } },
    },
    orderBy: { occurredAt: "desc" },
    take: limit,
  });
}

export async function aggregateYearUtilization(department: string, year: number) {
  const budgets = await prisma.departmentBudget.findMany({
    where: {
      department: { equals: department, mode: "insensitive" },
      year,
    },
    include: { lines: { include: { transactions: true } } },
  });
  let planned = 0;
  let committed = 0;
  let spent = 0;
  for (const budget of budgets) {
    for (const line of budget.lines) {
      const balances = computeLineBalances(toNumber(line.amount), line.transactions);
      planned += balances.planned;
      committed += balances.committed;
      spent += balances.spent;
    }
  }
  const available = planned - committed - spent;
  const utilization =
    planned > 0 ? Math.round(((committed + spent) / planned) * 1000) / 10 : 0;
  return {
    planned: Math.round(planned),
    committed: Math.round(committed),
    spent: Math.round(spent),
    available: Math.round(available),
    utilizationPercent: utilization,
  };
}
