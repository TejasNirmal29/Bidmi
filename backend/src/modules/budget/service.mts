import type { Decimalish } from "@/modules/shared/lib/decimalish.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import {
  assertBuyer,
  assertBuyerCanWrite,
  assertAdmin,
} from "@/modules/shared/lib/guards.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import {
  assertCategoryForDepartment,
  categoriesForDepartment,
} from "@/modules/shared/lib/rfq-lists.mts";
import { AUDIT } from "@/constants/main.mts";
import AuditService from "@/utils/audit.service.mts";
import type { BudgetListQueryDtoType, UpsertBudgetDtoType, BudgetTransactionListQueryDtoType } from "./dto.mts";
import { budgetRepository } from "./repository.mts";
import {
  aggregateYearUtilization,
  computeLineBalances,
  listTransactionsForBudgetYear,
} from "./ledger.mts";

function toNumber(value: Decimalish) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function serialize(row: NonNullable<Awaited<ReturnType<typeof budgetRepository.findById>>>) {
  const lines = (row.lines ?? []).map((line) => ({
    id: line.id,
    category: line.category,
    amount: toNumber(line.amount),
  }));
  return {
    id: row.id,
    department: row.department,
    year: row.year,
    month: row.month || null,
    periodType: row.periodType,
    currency: row.currency,
    totalAmount: lines.reduce((sum, line) => sum + line.amount, 0),
    lines,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function monthLinesOf(dto: UpsertBudgetDtoType, month: number) {
  return dto.monthLines?.[String(month)] ?? [];
}

async function assertLists(dto: UpsertBudgetDtoType) {
  const lists = await platformConfigRepository.getRfqLists();
  const departments = lists.departments.map((item) => item.toLowerCase());
  if (!departments.includes(dto.department.trim().toLowerCase())) {
    throw new AppError("Choose a valid department", 400);
  }
  const departmentCategories = categoriesForDepartment(
    lists.departmentCategories,
    dto.department,
  );
  if (!departmentCategories.length) {
    throw new AppError(
      `Add categories for department "${dto.department}" in Settings`,
      400,
    );
  }

  for (const line of dto.yearLines) {
    assertCategoryForDepartment(
      lists.departmentCategories,
      dto.department,
      line.category,
    );
  }

  const missingYear = departmentCategories.filter(
    (category) =>
      !dto.yearLines.some(
        (line) => line.category.toLowerCase() === category.toLowerCase(),
      ),
  );
  if (missingYear.length) {
    throw new AppError(
      "Enter a year amount for every category of this department. Zero is allowed.",
      400,
    );
  }

  if (!dto.includeMonth) return;

  for (let month = 1; month <= 12; month += 1) {
    const lines = monthLinesOf(dto, month);
    if (!lines.length) {
      throw new AppError(`Fill a budget for every month of ${dto.year}`, 400);
    }
    for (const line of lines) {
      assertCategoryForDepartment(
        lists.departmentCategories,
        dto.department,
        line.category,
      );
    }
    const missingMonth = departmentCategories.filter(
      (category) =>
        !lines.some(
          (line) => line.category.toLowerCase() === category.toLowerCase(),
        ),
    );
    if (missingMonth.length) {
      throw new AppError(
        `Fill every category for month ${month}`,
        400,
      );
    }
  }

  for (const category of departmentCategories) {
    const yearAmount = toNumber(
      dto.yearLines.find(
        (line) => line.category.toLowerCase() === category.toLowerCase(),
      )?.amount,
    );
    let monthSum = 0;
    for (let month = 1; month <= 12; month += 1) {
      monthSum += toNumber(
        monthLinesOf(dto, month).find(
          (line) => line.category.toLowerCase() === category.toLowerCase(),
        )?.amount,
      );
    }
    if (Math.abs(monthSum - yearAmount) > 0.01) {
      throw new AppError(
        `Monthly amounts for "${category}" must add up to the year total`,
        400,
      );
    }
  }
}

class BudgetService {
  async list(params: BudgetListQueryDtoType, actor: JWTPayload) {
    assertBuyer(actor);
    const rows = await budgetRepository.list(params);
    const utilCache = new Map<string, Awaited<ReturnType<typeof aggregateYearUtilization>>>();
    const serialized = [];
    for (const row of rows) {
      const item = serialize(row);
      const key = `${item.department.toLowerCase()}::${item.year}`;
      if (!utilCache.has(key)) {
        utilCache.set(
          key,
          await aggregateYearUtilization(item.department, item.year),
        );
      }
      serialized.push({
        ...item,
        utilization: utilCache.get(key) ?? null,
      });
    }
    return serialized;
  }

  async create(dto: UpsertBudgetDtoType, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    assertBuyerCanWrite(actor);
    await assertLists(dto);
    const existing = await budgetRepository.findByKey(
      dto.department,
      dto.year,
      0,
    );
    if (existing) {
      throw new AppError(
        "A year budget already exists for this department. Edit it instead.",
        409,
      );
    }
    const row = await budgetRepository.replaceYearGroup(dto, actor.sub);
    void AuditService.log({
      action: AUDIT.BUDGET_CREATED,
      entityType: "DepartmentBudget",
      entityId: row.id,
      performedByUserId: actor.sub,
      description: `Year budget created for ${row.department} ${row.year}${
        dto.includeMonth ? " with all 12 months" : ""
      }`,
      ipAddress: ip,
    });
    return serialize(row);
  }

  async update(
    id: string,
    dto: UpsertBudgetDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    assertBuyerCanWrite(actor);
    const current = await budgetRepository.findById(id);
    if (!current) throw new AppError("Budget not found", 404);
    await assertLists(dto);
    const yearRow =
      current.month === 0
        ? current
        : await budgetRepository.findByKey(current.department, current.year, 0);
    const clash = await budgetRepository.findByKey(
      dto.department,
      dto.year,
      0,
    );
    if (clash && yearRow && clash.id !== yearRow.id) {
      throw new AppError(
        "A year budget already exists for this department and year",
        409,
      );
    }
    const row = await budgetRepository.replaceYearGroup(dto, actor.sub, {
      yearId: yearRow?.id,
      department: current.department,
      year: current.year,
    });
    void AuditService.log({
      action: AUDIT.BUDGET_UPDATED,
      entityType: "DepartmentBudget",
      entityId: row.id,
      performedByUserId: actor.sub,
      description: `Year budget updated for ${row.department} ${row.year}`,
      ipAddress: ip,
    });
    return serialize(row);
  }

  async remove(id: string, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    assertBuyerCanWrite(actor);
    assertAdmin(actor);
    const current = await budgetRepository.findById(id);
    if (!current) throw new AppError("Budget not found", 404);
    await budgetRepository.deleteYearGroup(current.department, current.year);
    void AuditService.log({
      action: AUDIT.BUDGET_DELETED,
      entityType: "DepartmentBudget",
      entityId: id,
      performedByUserId: actor.sub,
      description: `Year budget deleted for ${current.department} ${current.year}`,
      ipAddress: ip,
    });
    return { id };
  }

  async getSummary(id: string, actor: JWTPayload) {
    assertBuyer(actor);
    const current = await budgetRepository.findById(id);
    if (!current) throw new AppError("Budget not found", 404);
    const group = await budgetRepository.findYearGroup(current.department, current.year);
    const yearBudget = group.find((row) => row.month === 0) ?? current;
    const utilization = await aggregateYearUtilization(
      yearBudget.department,
      yearBudget.year,
    );
    const lineSummaries = await Promise.all(
      (yearBudget.lines ?? []).map(async (line) => {
        const txs = await budgetRepository.listTransactionsForLine(line.id);
        const balances = computeLineBalances(toNumber(line.amount), txs);
        return {
          id: line.id,
          category: line.category,
          ...balances,
        };
      }),
    );
    const transactions = await listTransactionsForBudgetYear(
      yearBudget.department,
      yearBudget.year,
      50,
    );
    return {
      department: yearBudget.department,
      year: yearBudget.year,
      currency: yearBudget.currency,
      ...utilization,
      lines: lineSummaries,
      transactions: transactions.map((row) => ({
        id: row.id,
        type: row.type,
        amount: toNumber(row.amount),
        department: row.department,
        category: row.category,
        year: row.year,
        month: row.month,
        note: row.note,
        occurredAt: row.occurredAt,
        poCode: row.purchaseOrder?.poCode ?? null,
        rfqCode: row.rfq?.rfqCode ?? null,
        rfqTitle: row.rfq?.title ?? null,
        performedBy: row.performedBy?.name ?? null,
      })),
    };
  }

  async listTransactions(
    params: BudgetTransactionListQueryDtoType,
    actor: JWTPayload,
  ) {
    assertBuyer(actor);
    const rows = await budgetRepository.listTransactions(params);
    return rows.map((row) => ({
      id: row.id,
      type: row.type,
      amount: toNumber(row.amount),
      department: row.department,
      category: row.category,
      year: row.year,
      month: row.month,
      note: row.note,
      occurredAt: row.occurredAt,
      purchaseOrderId: row.purchaseOrderId,
      poCode: row.purchaseOrder?.poCode ?? null,
      rfqId: row.rfqId,
      rfqCode: row.rfq?.rfqCode ?? null,
      performedBy: row.performedBy?.name ?? null,
    }));
  }
}

export const budgetService = new BudgetService();
