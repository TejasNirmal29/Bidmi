import type { Decimalish } from "@/modules/shared/lib/decimalish.mts";
import { prisma } from "@/lib/prisma.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";
import {
  assertOrgOwnership,
  requireOrganizationId,
} from "@/lib/orgGuard.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { AUDIT } from "@/constants/main.mts";
import { auditFire } from "@/modules/shared/lib/side-effects.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import {
  assertCategoryForDepartment,
  categoriesForDepartment,
} from "@/modules/shared/lib/rfq-lists.mts";
import {
  computeLineBalances,
  type BudgetLineBalances,
} from "./ledger-math.mts";

export type { BudgetLineBalances } from "./ledger-math.mts";
export { computeLineBalances } from "./ledger-math.mts";

export type ResolvedBudgetLine = {
  budgetLineId: string;
  budgetId: string;
  organizationId: string;
  department: string;
  category: string;
  year: number;
  month: number;
  currency: string;
  planned: number;
  balances: BudgetLineBalances;
  /** True when this resolve path created the year budget and/or category line. */
  created?: boolean;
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

  assertOrgOwnership(line.budget.organizationId, getRequestOrganizationId());

  const planned = toNumber(line.amount);
  const balances = computeLineBalances(planned, line.transactions);
  return {
    budgetLineId: line.id,
    budgetId: line.budgetId,
    organizationId: line.budget.organizationId,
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
    organizationId: match.budget.organizationId,
    department: match.budget.department,
    category: match.line.category,
    year: match.budget.year,
    month: match.budget.month,
    currency: match.budget.currency,
    planned,
    balances,
  } satisfies ResolvedBudgetLine;
}

/**
 * If no year-level department budget + category line exists, create it.
 * Planned amount defaults to `plannedAmount` (typically the PO net) so the
 * first commit is not forced over-budget. Existing lines are left unchanged.
 *
 * Concurrent creates may hit unique (org, dept, year, month=0) — on P2002 we
 * re-resolve and return the winner's line.
 */
export async function ensureBudgetLine(input: {
  department: string;
  category: string;
  year: number;
  currency?: string;
  plannedAmount: number;
  createdById: string;
}): Promise<ResolvedBudgetLine> {
  const department = input.department?.trim();
  const category = input.category?.trim();
  if (!department || !category) {
    throw new AppError(
      "Department and category are required to create a budget",
      400,
    );
  }
  if (!Number.isInteger(input.year) || input.year < 2000) {
    throw new AppError("Invalid budget year", 400);
  }

  const lists = await platformConfigRepository.getRfqLists();
  const departments = lists.departments.map((item) => item.toLowerCase());
  if (!departments.includes(department.toLowerCase())) {
    throw new AppError(
      `Department "${department}" is not in RFQ lists — add it in Settings before budgeting`,
      400,
    );
  }
  assertCategoryForDepartment(
    lists.departmentCategories,
    department,
    category,
  );

  const organizationId = requireOrganizationId(getRequestOrganizationId());
  const plannedAmount = Math.max(0, roundToCents(toNumber(input.plannedAmount)));
  const currency = (input.currency ?? "INR").trim() || "INR";

  const existing = await resolveBudgetLine({
    department,
    category,
    year: input.year,
    month: 0,
  });
  if (existing) return { ...existing, created: false };

  try {
    const result = await prisma.$transaction(async (tx) => {
      let yearBudget = await tx.departmentBudget.findFirst({
        where: {
          organizationId,
          department: { equals: department, mode: "insensitive" },
          year: input.year,
          month: 0,
        },
        include: { lines: true },
      });

      let createdBudget = false;
      let createdLine = false;

      if (!yearBudget) {
        const allCategories = categoriesForDepartment(
          lists.departmentCategories,
          department,
        );
        const lineCreates = allCategories.map((cat) => ({
          category: cat,
          amount:
            cat.toLowerCase() === category.toLowerCase() ? plannedAmount : 0,
        }));
        if (
          !lineCreates.some(
            (row) => row.category.toLowerCase() === category.toLowerCase(),
          )
        ) {
          lineCreates.push({ category, amount: plannedAmount });
        }

        yearBudget = await tx.departmentBudget.create({
          data: {
            organizationId,
            department,
            year: input.year,
            month: 0,
            periodType: "YEAR",
            currency,
            createdById: input.createdById,
            lines: { create: lineCreates },
          },
          include: { lines: true },
        });
        createdBudget = true;
        createdLine = true;
      } else {
        const hasLine = yearBudget.lines.some(
          (row) => row.category.toLowerCase() === category.toLowerCase(),
        );
        if (!hasLine) {
          await tx.departmentBudgetLine.create({
            data: {
              budgetId: yearBudget.id,
              category,
              amount: plannedAmount,
            },
          });
          yearBudget = await tx.departmentBudget.findUniqueOrThrow({
            where: { id: yearBudget.id },
            include: { lines: true },
          });
          createdLine = true;
        }
      }

      const line = yearBudget.lines.find(
        (row) => row.category.toLowerCase() === category.toLowerCase(),
      );
      if (!line) {
        throw new AppError("Failed to create budget category line", 500);
      }
      return { budget: yearBudget, line, createdBudget, createdLine };
    });

    const planned = toNumber(result.line.amount);
    const didCreate = result.createdBudget || result.createdLine;

    if (didCreate) {
      auditFire({
        entityType: "DepartmentBudget",
        entityId: result.budget.id,
        action: AUDIT.BUDGET_CREATED,
        performedByUserId: input.createdById,
        description: result.createdBudget
          ? `Auto-created year budget for ${result.budget.department} ${result.budget.year} (planned ${category}=${plannedAmount} from PO)`
          : `Auto-added category "${category}" to ${result.budget.department} ${result.budget.year} budget (planned=${plannedAmount} from PO)`,
        changePayload: {
          autoCreated: true,
          seededFromPo: true,
          department: result.budget.department,
          year: result.budget.year,
          category,
          plannedAmount,
          createdBudget: result.createdBudget,
          createdLine: result.createdLine,
        },
      });
    }

    return {
      budgetLineId: result.line.id,
      budgetId: result.budget.id,
      organizationId: result.budget.organizationId,
      department: result.budget.department,
      category: result.line.category,
      year: result.budget.year,
      month: result.budget.month,
      currency: result.budget.currency,
      planned,
      balances: computeLineBalances(planned, []),
      created: didCreate,
    };
  } catch (err) {
    if (isUniqueViolation(err)) {
      const raced = await resolveBudgetLine({
        department,
        category,
        year: input.year,
        month: 0,
      });
      if (raced) return { ...raced, created: false };
    }
    throw err;
  }
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: string }).code === "P2002"
  );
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
    // No matching budget → treat as fully over budget so UI can show negative impact.
    overBudget: resolved
      ? resolved.balances.available < amount
      : amount > 0,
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
  const organizationId = requireOrganizationId(getRequestOrganizationId());
  return prisma.budgetTransaction.findMany({
    where: {
      organizationId,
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
  // DepartmentBudgetLine is outside TENANT_MODELS — must scope via parent budget.
  const organizationId = requireOrganizationId(getRequestOrganizationId());
  const lines = await prisma.departmentBudgetLine.findMany({
    where: {
      budget: {
        organizationId,
        department: { equals: department, mode: "insensitive" },
        year,
      },
    },
    select: { id: true, amount: true, budget: { select: { month: true } } },
  });

  const hasYearLines = lines.some((line) => (line.budget?.month ?? 0) === 0);
  const plannedLines = hasYearLines
    ? lines.filter((line) => (line.budget?.month ?? 0) === 0)
    : lines;
  let planned = 0;
  for (const line of plannedLines) planned += toNumber(line.amount);

  const lineIds = lines.map((line) => line.id);
  let commitTotal = 0;
  let releaseTotal = 0;
  let spendTotal = 0;
  if (lineIds.length) {
    const sums = await prisma.budgetTransaction.groupBy({
      by: ["type"],
      where: { budgetLineId: { in: lineIds }, organizationId },
      _sum: { amount: true },
    });
    for (const row of sums) {
      const amount = toNumber(row._sum.amount ?? 0);
      if (row.type === "COMMIT") commitTotal += amount;
      else if (row.type === "RELEASE") releaseTotal += amount;
      else if (row.type === "SPEND") spendTotal += amount;
    }
  }

  const plannedRounded = Math.round(planned * 100) / 100;
  const committed = Math.max(
    0,
    Math.round((commitTotal - releaseTotal - spendTotal) * 100) / 100,
  );
  const spent = Math.round(spendTotal * 100) / 100;
  const available = Math.round((plannedRounded - committed - spent) * 100) / 100;
  const utilization =
    plannedRounded > 0
      ? Math.round(((committed + spent) / plannedRounded) * 1000) / 10
      : 0;
  return {
    planned: Math.round(plannedRounded),
    committed: Math.round(committed),
    spent: Math.round(spent),
    available: Math.round(available),
    utilizationPercent: utilization,
  };
}
