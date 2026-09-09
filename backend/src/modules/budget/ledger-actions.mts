import { AppError } from "@/middlewares/error.middleware.mts";
import { prisma } from "@/lib/prisma.mts";
import { AUDIT } from "@/constants/main.mts";
import { auditFire } from "@/modules/shared/lib/side-effects.mts";
import { computeLineBalances } from "./ledger-math.mts";
import {
  ensureBudgetLine,
  resolveBudgetLine,
  resolveBudgetLineForPo,
  type ResolvedBudgetLine,
} from "./ledger.mts";

export type PoBudgetActionInput = {
  deduct?: boolean;
  budgetLineId?: string;
  amount?: number;
  note?: string;
  acknowledgeOverBudget?: boolean;
  department?: string;
  category?: string;
  year?: number;
  month?: number;
};

function toNumber(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function roundToCents(value: number) {
  return Math.round(value * 100) / 100;
}

async function getCommitAmount(
  purchaseOrderId: string,
  client: Pick<typeof prisma, "budgetTransaction"> = prisma,
) {
  const rows = await client.budgetTransaction.findMany({
    where: { purchaseOrderId },
  });
  const commit = rows
    .filter((row) => row.type === "COMMIT")
    .reduce((sum, row) => sum + toNumber(row.amount), 0);
  const release = rows
    .filter((row) => row.type === "RELEASE")
    .reduce((sum, row) => sum + toNumber(row.amount), 0);
  const spend = rows
    .filter((row) => row.type === "SPEND")
    .reduce((sum, row) => sum + toNumber(row.amount), 0);
  return roundToCents(Math.max(0, commit - release - spend));
}

async function loadPo(id: string) {
  return prisma.purchaseOrder.findUnique({
    where: { id },
    include: {
      rfq: {
        select: {
          id: true,
          rfqCode: true,
          title: true,
          requestingDept: true,
          category: true,
          currency: true,
        },
      },
    },
  });
}

export async function previewPoBudgetImpact(
  po: NonNullable<Awaited<ReturnType<typeof loadPo>>>,
  input?: PoBudgetActionInput,
) {
  const legacyBudget =
    input?.department && input?.category && input?.year
      ? {
          department: input.department,
          category: input.category,
          year: input.year,
          month: input.month,
          budgetLineId: input.budgetLineId,
        }
      : undefined;

  return resolveBudgetLineForPo({
    id: po.id,
    netPayableAmount: input?.amount ?? po.netPayableAmount,
    budgetLineId: input?.budgetLineId ?? po.budgetLineId,
    issuedAt: po.issuedAt,
    deliveredAt: po.deliveredAt,
    rfq: po.rfq,
    legacyBudget,
  });
}

async function pickLine(
  po: NonNullable<Awaited<ReturnType<typeof loadPo>>>,
  input: PoBudgetActionInput,
  amount: number,
  actorUserId: string,
): Promise<ResolvedBudgetLine> {
  const legacyBudget =
    input.department && input.category && input.year
      ? {
          department: input.department,
          category: input.category,
          year: input.year,
          month: input.month,
          budgetLineId: input.budgetLineId,
        }
      : undefined;

  let resolved = await resolveBudgetLineForPo({
    id: po.id,
    netPayableAmount: amount,
    budgetLineId: input.budgetLineId ?? po.budgetLineId,
    issuedAt: new Date(),
    rfq: po.rfq,
    legacyBudget,
  });

  if (!resolved.line) {
    const department =
      input.department?.trim() || po.rfq?.requestingDept?.trim() || "";
    const category = input.category?.trim() || po.rfq?.category?.trim() || "";
    const when = po.issuedAt ?? new Date();
    const year = input.year ?? when.getFullYear();
    resolved = {
      ...resolved,
      line: await ensureBudgetLine({
        department,
        category,
        year,
        currency: po.rfq?.currency ?? undefined,
        plannedAmount: amount,
        createdById: actorUserId,
      }),
      matched: true,
      overBudget: false,
    };
  }

  if (!resolved.line) {
    throw new AppError(
      "No matching department budget was found for this purchase order",
      404,
    );
  }

  if (
    po.rfq?.currency &&
    resolved.line.currency &&
    po.rfq.currency !== resolved.line.currency
  ) {
    throw new AppError(
      `Budget currency (${resolved.line.currency}) does not match PO currency (${po.rfq.currency})`,
      400,
    );
  }

  if (resolved.line.balances.available < amount && !input.acknowledgeOverBudget) {
    throw new AppError(
      `This PO exceeds available budget by ${Math.round(amount - resolved.line.balances.available)}. Confirm to proceed over budget.`,
      400,
    );
  }

  return resolved.line;
}

export async function commitBudgetForPo(
  purchaseOrderId: string,
  actorUserId: string,
  input: PoBudgetActionInput = {},
  ip?: string,
) {
  if (input.deduct === false) return null;

  const po = await loadPo(purchaseOrderId);
  if (!po) throw new AppError("Purchase order not found", 404);

  const amount = roundToCents(toNumber(input.amount ?? po.netPayableAmount));
  if (!(amount > 0)) throw new AppError("PO amount must be greater than zero", 400);

  const line = await pickLine(po, input, amount, actorUserId);

  const tx = await prisma.$transaction(async (client) => {
    // Serialize commits for this PO to prevent double-commit races.
    await client.$executeRaw`
      SELECT id FROM purchase_orders WHERE id = ${purchaseOrderId} FOR UPDATE
    `;
    await client.$executeRaw`
      SELECT id FROM department_budget_lines WHERE id = ${line.budgetLineId} FOR UPDATE
    `;
    const existing = await client.budgetTransaction.findFirst({
      where: { purchaseOrderId, type: "COMMIT" },
    });
    const spent = await client.budgetTransaction.findFirst({
      where: { purchaseOrderId, type: "SPEND" },
    });
    if (existing && !spent) {
      throw new AppError(
        "Budget is already committed for this purchase order",
        409,
      );
    }

    const lineTxs = await client.budgetTransaction.findMany({
      where: { budgetLineId: line.budgetLineId },
      select: { type: true, amount: true },
    });
    const live = computeLineBalances(line.planned, lineTxs);
    if (live.available < amount && !input.acknowledgeOverBudget) {
      throw new AppError(
        `This PO exceeds available budget by ${Math.round(amount - live.available)}. Confirm to proceed over budget.`,
        400,
      );
    }

    const created = await client.budgetTransaction.create({
      data: {
        organizationId: line.organizationId,
        budgetLineId: line.budgetLineId,
        purchaseOrderId,
        rfqId: po.rfqId,
        type: "COMMIT",
        amount,
        department: line.department,
        category: line.category,
        year: line.year,
        month: line.month,
        note: input.note,
        performedByUserId: actorUserId,
      },
    });
    await client.purchaseOrder.update({
      where: { id: purchaseOrderId },
      data: {
        budgetLineId: line.budgetLineId,
        budgetCommittedAt: new Date(),
      },
    });
    return created;
  });

  auditFire({
    entityType: "BudgetTransaction",
    entityId: tx.id,
    action: AUDIT.BUDGET_COMMITTED,
    performedByUserId: actorUserId,
    rfqId: po.rfqId ?? undefined,
    vendorId: po.vendorId,
    description: `Committed ${amount} against ${line.department} / ${line.category}`,
    changePayload: { purchaseOrderId, amount, budgetLineId: line.budgetLineId },
    ipAddress: ip,
  });

  return tx;
}

export async function spendBudgetForPo(
  purchaseOrderId: string,
  actorUserId: string,
  input: { note?: string; finalizeSpend?: boolean } = {},
  ip?: string,
) {
  if (input.finalizeSpend === false) return null;

  const po = await loadPo(purchaseOrderId);
  if (!po) throw new AppError("Purchase order not found", 404);

  const line =
    (po.budgetLineId ? await resolveBudgetLine({ department: "", category: "", year: 0, budgetLineId: po.budgetLineId }) : null) ??
    (await resolveBudgetLineForPo({
      id: po.id,
      netPayableAmount: po.netPayableAmount,
      budgetLineId: po.budgetLineId,
      issuedAt: po.issuedAt,
      rfq: po.rfq,
    })).line;

  if (!line) {
    throw new AppError("No committed budget line found for this purchase order", 400);
  }

  const tx = await prisma.$transaction(async (client) => {
    await client.$executeRaw`
      SELECT id FROM purchase_orders WHERE id = ${purchaseOrderId} FOR UPDATE
    `;
    await client.$executeRaw`
      SELECT id FROM department_budget_lines WHERE id = ${line.budgetLineId} FOR UPDATE
    `;
    const existingSpend = await client.budgetTransaction.findFirst({
      where: { purchaseOrderId, type: "SPEND" },
    });
    if (existingSpend) return { row: existingSpend, created: false };

    const amount = await getCommitAmount(purchaseOrderId, client);
    if (!(amount > 0)) {
      return { row: null, created: false };
    }

    const created = await client.budgetTransaction.create({
      data: {
        organizationId: line.organizationId,
        budgetLineId: line.budgetLineId,
        purchaseOrderId,
        rfqId: po.rfqId,
        type: "SPEND",
        amount,
        department: line.department,
        category: line.category,
        year: line.year,
        month: line.month,
        note: input.note,
        performedByUserId: actorUserId,
      },
    });
    await client.purchaseOrder.update({
      where: { id: purchaseOrderId },
      data: { budgetSpentAt: new Date() },
    });
    return { row: created, created: true };
  });

  if (!tx.row) return null;

  if (tx.created) {
    const amount = toNumber(tx.row.amount);
    auditFire({
      entityType: "BudgetTransaction",
      entityId: tx.row.id,
      action: AUDIT.BUDGET_SPENT,
      performedByUserId: actorUserId,
      rfqId: po.rfqId ?? undefined,
      vendorId: po.vendorId,
      description: `Spent ${amount} for ${line.department} / ${line.category}`,
      changePayload: { purchaseOrderId, amount, budgetLineId: line.budgetLineId },
      ipAddress: ip,
    });
  }

  return tx.row;
}

export async function releaseBudgetForPo(
  purchaseOrderId: string,
  actorUserId: string,
  note?: string,
  ip?: string,
) {
  const po = await loadPo(purchaseOrderId);
  if (!po) return null;

  const line =
    (po.budgetLineId
      ? await resolveBudgetLine({
          department: "",
          category: "",
          year: 0,
          budgetLineId: po.budgetLineId,
        })
      : null) ??
    (
      await resolveBudgetLineForPo({
        id: po.id,
        netPayableAmount: po.netPayableAmount,
        budgetLineId: po.budgetLineId,
        issuedAt: po.issuedAt,
        rfq: po.rfq,
      })
    ).line;

  if (!line) return null;

  const tx = await prisma.$transaction(async (client) => {
    await client.$executeRaw`
      SELECT id FROM purchase_orders WHERE id = ${purchaseOrderId} FOR UPDATE
    `;
    await client.$executeRaw`
      SELECT id FROM department_budget_lines WHERE id = ${line.budgetLineId} FOR UPDATE
    `;
    const amount = await getCommitAmount(purchaseOrderId, client);
    if (!(amount > 0)) return null;

    return client.budgetTransaction.create({
      data: {
        organizationId: line.organizationId,
        budgetLineId: line.budgetLineId,
        purchaseOrderId,
        rfqId: po.rfqId,
        type: "RELEASE",
        amount,
        department: line.department,
        category: line.category,
        year: line.year,
        month: line.month,
        note,
        performedByUserId: actorUserId,
      },
    });
  });

  if (!tx) return null;

  auditFire({
    entityType: "BudgetTransaction",
    entityId: tx.id,
    action: AUDIT.BUDGET_RELEASED,
    performedByUserId: actorUserId,
    rfqId: po.rfqId ?? undefined,
    vendorId: po.vendorId,
    description: `Released ${toNumber(tx.amount)} for cancelled PO`,
    changePayload: {
      purchaseOrderId,
      amount: toNumber(tx.amount),
      budgetLineId: line.budgetLineId,
    },
    ipAddress: ip,
  });

  return tx;
}

export { loadPo, resolveBudgetLineForPo };
