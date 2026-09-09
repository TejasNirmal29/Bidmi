import { prisma } from "@/lib/prisma.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";
import type { UpsertBudgetDtoType, BudgetListQueryDtoType } from "./dto.mts";

function monthLinesOf(dto: UpsertBudgetDtoType, month: number) {
  return dto.monthLines?.[String(month)] ?? [];
}

export const budgetRepository = {
  async list(params: BudgetListQueryDtoType) {
    return prisma.departmentBudget.findMany({
      where: {
        ...(params.year ? { year: params.year } : {}),
        ...(params.month != null ? { month: params.month } : {}),
        ...(params.department
          ? { department: { equals: params.department, mode: "insensitive" } }
          : {}),
      },
      include: { lines: { orderBy: { category: "asc" } } },
      orderBy: [{ department: "asc" }, { year: "desc" }, { month: "asc" }],
    });
  },

  async findById(id: string) {
    return prisma.departmentBudget.findUnique({
      where: { id },
      include: { lines: { orderBy: { category: "asc" } } },
    });
  },

  async findByKey(department: string, year: number, month: number) {
    return prisma.departmentBudget.findFirst({
      where: {
        department: { equals: department, mode: "insensitive" },
        year,
        month,
      },
      select: { id: true, department: true },
    });
  },

  async findYearGroup(department: string, year: number) {
    return prisma.departmentBudget.findMany({
      where: {
        department: { equals: department, mode: "insensitive" },
        year,
      },
      include: { lines: { orderBy: { category: "asc" } } },
      orderBy: { month: "asc" },
    });
  },

  async replaceYearGroup(
    dto: UpsertBudgetDtoType,
    createdById: string,
    existing?: { yearId?: string; department: string; year: number },
  ) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    return prisma.$transaction(async (tx) => {
      const department = dto.department;
      const year = dto.year;

      if (existing?.department != null && existing?.year != null) {
        await tx.departmentBudget.deleteMany({
          where: {
            department: { equals: existing.department, mode: "insensitive" },
            year: existing.year,
            month: { gt: 0 },
          },
        });
      }

      await tx.departmentBudget.deleteMany({
        where: {
          department: { equals: department, mode: "insensitive" },
          year,
          ...(existing?.yearId ? { id: { not: existing.yearId } } : {}),
        },
      });

      const yearData = {
        department,
        year,
        month: 0,
        periodType: "YEAR" as const,
        currency: dto.currency ?? "INR",
      };

      const yearRow = existing?.yearId
        ? await tx.departmentBudget.update({
            where: { id: existing.yearId },
            data: {
              ...yearData,
              lines: {
                deleteMany: {},
                create: dto.yearLines.map((line) => ({
                  category: line.category,
                  amount: line.amount,
                })),
              },
            },
            include: { lines: { orderBy: { category: "asc" } } },
          })
        : await tx.departmentBudget.create({
            data: {
              ...yearData,
              organizationId,
              createdById,
              lines: {
                create: dto.yearLines.map((line) => ({
                  category: line.category,
                  amount: line.amount,
                })),
              },
            },
            include: { lines: { orderBy: { category: "asc" } } },
          });

      if (dto.includeMonth) {
        for (let month = 1; month <= 12; month += 1) {
          await tx.departmentBudget.create({
            data: {
              organizationId,
              department,
              year,
              month,
              periodType: "MONTH",
              currency: dto.currency ?? "INR",
              createdById,
              lines: {
                create: monthLinesOf(dto, month).map((line) => ({
                  category: line.category,
                  amount: line.amount,
                })),
              },
            },
          });
        }
      }

      return yearRow;
    });
  },

  async deleteYearGroup(department: string, year: number) {
    return prisma.departmentBudget.deleteMany({
      where: {
        department: { equals: department, mode: "insensitive" },
        year,
      },
    });
  },

  async listTransactions(params: {
    department?: string;
    year?: number;
    purchaseOrderId?: string;
    rfqId?: string;
    limit?: number;
  }) {
    return prisma.budgetTransaction.findMany({
      where: {
        ...(params.department
          ? { department: { equals: params.department, mode: "insensitive" } }
          : {}),
        ...(params.year ? { year: params.year } : {}),
        ...(params.purchaseOrderId
          ? { purchaseOrderId: params.purchaseOrderId }
          : {}),
        ...(params.rfqId ? { rfqId: params.rfqId } : {}),
      },
      include: {
        purchaseOrder: { select: { id: true, poCode: true } },
        rfq: { select: { id: true, rfqCode: true, title: true } },
        performedBy: { select: { id: true, name: true } },
      },
      orderBy: { occurredAt: "desc" },
      take: params.limit ?? 100,
    });
  },

  async listTransactionsForLine(budgetLineId: string) {
    return prisma.budgetTransaction.findMany({
      where: { budgetLineId },
    });
  },
};
