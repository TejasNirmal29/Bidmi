import { prisma } from "@/lib/prisma.mts";
import type { ReportQueryDtoType } from "./dto.mts";

function buildDateRange(fromDate?: Date, toDate?: Date) {
  if (!fromDate && !toDate) return undefined;
  return {
    ...(fromDate ? { gte: fromDate } : {}),
    ...(toDate ? { lte: toDate } : {}),
  };
}

export const reportsRepository = {
  async fetchBuyerDataset(params: ReportQueryDtoType) {
    const createdAt = buildDateRange(params.fromDate, params.toDate);
    const rfqWhere = createdAt ? { createdAt } : {};

    const [rfqs, vendors, auditLogs, negotiations, purchaseOrders, spendTransactions] =
      await Promise.all([
        prisma.rfq.findMany({
          where: rfqWhere,
          select: {
            id: true,
            rfqCode: true,
            title: true,
            category: true,
            requestingDept: true,
            deliveryLocation: true,
            status: true,
            currency: true,
            createdAt: true,
            publishedAt: true,
            submissionDeadline: true,
            awardedAt: true,
            awardedAmount: true,
            budgetAmount: true,
            awardedVendorId: true,
            evaluationCompletedAt: true,
            rankingsApprovedAt: true,
            rankingsPublishedAt: true,
            createdById: true,
            createdBy: { select: { id: true, name: true, email: true } },
            awardedVendor: {
              select: { id: true, tradingName: true, vendorCode: true },
            },
            _count: {
              select: {
                invitedVendors: true,
                quotations: true,
                negotiations: true,
              },
            },
            quotations: {
              where: { status: { in: ["SUBMITTED", "REVISED"] } },
              select: {
                vendorId: true,
                grandTotal: true,
                submittedAt: true,
                status: true,
              },
              take: 200,
            },
            bidRankings: {
              select: {
                vendorId: true,
                rankPosition: true,
                quotedAmount: true,
                publishedAt: true,
                vendor: { select: { tradingName: true, vendorCode: true } },
              },
              take: 200,
            },
            purchaseOrders: {
              select: {
                netPayableAmount: true,
                issuedAt: true,
                status: true,
                vendorId: true,
              },
              take: 100,
            },
            invitedVendors: {
              select: {
                vendorId: true,
                invitedAt: true,
                firstViewedAt: true,
              },
              take: 500,
            },
          },
          orderBy: { createdAt: "desc" },
          take: 200,
        }),
        prisma.vendor.findMany({
          select: {
            id: true,
            tradingName: true,
            vendorCode: true,
            status: true,
            supplyCategories: true,
            createdAt: true,
            cumulativePoValue: true,
            totalPoCount: true,
          },
          take: 500,
        }),
        prisma.auditLog.findMany({
          where: createdAt ? { occurredAt: createdAt } : {},
          select: {
            id: true,
            action: true,
            entityType: true,
            entityId: true,
            rfqId: true,
            vendorId: true,
            performedByUserId: true,
            description: true,
            occurredAt: true,
            performedBy: { select: { id: true, name: true } },
          },
          orderBy: { occurredAt: "desc" },
          take: 300,
        }),
        prisma.negotiation.findMany({
          where: rfqWhere.createdAt
            ? { rfq: { createdAt: rfqWhere.createdAt } }
            : {},
          select: {
            id: true,
            status: true,
            rfqId: true,
            vendorId: true,
            createdAt: true,
            updatedAt: true,
            rfq: { select: { rfqCode: true, title: true, currency: true } },
            vendor: { select: { tradingName: true, vendorCode: true } },
            _count: { select: { messages: true } },
          },
          take: 300,
        }),
        prisma.purchaseOrder.findMany({
          where: createdAt ? { createdAt } : {},
          select: {
            id: true,
            poCode: true,
            origin: true,
            currency: true,
            vendorNameSnapshot: true,
            createdAt: true,
            submittedAt: true,
            approvedAt: true,
            netPayableAmount: true,
            issuedAt: true,
            status: true,
            vendorId: true,
            rfqId: true,
            vendor: { select: { tradingName: true, vendorCode: true } },
            rfq: {
              select: {
                rfqCode: true,
                category: true,
                requestingDept: true,
                deliveryLocation: true,
                currency: true,
              },
            },
          },
          take: 300,
        }),
        prisma.budgetTransaction.findMany({
          where: {
            type: "SPEND",
            ...(createdAt ? { occurredAt: createdAt } : {}),
          },
          select: {
            amount: true,
            occurredAt: true,
            department: true,
            category: true,
            rfqId: true,
            purchaseOrderId: true,
            purchaseOrder: {
              select: {
                id: true,
                currency: true,
                poCode: true,
                netPayableAmount: true,
                issuedAt: true,
                status: true,
                vendorId: true,
                vendor: { select: { tradingName: true, vendorCode: true } },
                rfq: {
                  select: {
                    rfqCode: true,
                    category: true,
                    requestingDept: true,
                    currency: true,
                  },
                },
              },
            },
            rfq: {
              select: {
                id: true,
                rfqCode: true,
                title: true,
                category: true,
                requestingDept: true,
                currency: true,
                awardedAt: true,
                awardedVendor: {
                  select: { tradingName: true, vendorCode: true },
                },
              },
            },
          },
          orderBy: { occurredAt: "desc" },
          take: 500,
        }),
      ]);

    const [rfqCount, vendorCount, auditLogCount, negotiationCount, purchaseOrderCount, spendTransactionCount, rfqStatusGroups, poStatusGroups] = await Promise.all([
      prisma.rfq.count({ where: rfqWhere }),
      prisma.vendor.count(),
      prisma.auditLog.count({ where: createdAt ? { occurredAt: createdAt } : {} }),
      prisma.negotiation.count({ where: rfqWhere.createdAt ? { rfq: { createdAt: rfqWhere.createdAt } } : {} }),
      prisma.purchaseOrder.count({ where: createdAt ? { createdAt } : {} }),
      prisma.budgetTransaction.count({ where: { type: "SPEND", ...(createdAt ? { occurredAt: createdAt } : {}) } }),
      prisma.rfq.groupBy({ by: ["status"], where: rfqWhere, _count: { _all: true } }),
      prisma.purchaseOrder.groupBy({
        by: ["status", "origin", "currency"],
        where: createdAt ? { createdAt } : {},
        _count: { _all: true },
        _sum: { netPayableAmount: true },
      }),
    ]);

    return {
      rfqs,
      vendors,
      auditLogs,
      negotiations,
      purchaseOrders,
      spendTransactions,
      counts: { rfqs: rfqCount, vendors: vendorCount, auditLogs: auditLogCount, negotiations: negotiationCount, purchaseOrders: purchaseOrderCount, spendTransactions: spendTransactionCount, rfqStatusGroups, poStatusGroups },
    };
  },

  async fetchVendorDataset(vendorId: string, params: ReportQueryDtoType) {
    const createdAt = buildDateRange(params.fromDate, params.toDate);

    const rfqVendorWhere = {
      vendorId,
      ...(createdAt ? { invitedAt: createdAt } : {}),
    };

    const [invitations, quotations, rankings, purchaseOrders, negotiations, spendTransactions] =
      await Promise.all([
        prisma.rfqVendor.findMany({
          where: rfqVendorWhere,
          take: 500,
          select: {
            invitedAt: true,
            firstViewedAt: true,
            rfq: {
              select: {
                id: true,
                rfqCode: true,
                title: true,
                category: true,
                requestingDept: true,
                status: true,
                currency: true,
                submissionDeadline: true,
                awardedAt: true,
                awardedAmount: true,
                awardedVendorId: true,
                createdAt: true,
                publishedAt: true,
              },
            },
          },
        }),
        prisma.quotation.findMany({
          where: {
            vendorId,
            ...(createdAt ? { createdAt } : {}),
          },
          take: 500,
          select: {
            id: true,
            rfqId: true,
            grandTotal: true,
            submittedAt: true,
            status: true,
            createdAt: true,
            rfq: { select: { rfqCode: true, title: true, currency: true } },
          },
        }),
        prisma.bidRanking.findMany({
          where: {
            vendorId,
            OR: [
              { publishedAt: { not: null } },
              { rfq: { awardedVendorId: vendorId } },
            ],
          },
          take: 500,
          select: {
            rankPosition: true,
            rankLabel: true,
            quotedAmount: true,
            status: true,
            publishedAt: true,
            rfq: {
              select: {
                id: true,
                rfqCode: true,
                title: true,
                status: true,
                category: true,
                awardedVendorId: true,
                awardedAmount: true,
                awardedAt: true,
                createdAt: true,
                currency: true,
                leaderboardEnabled: true,
              },
            },
          },
        }),
        prisma.purchaseOrder.findMany({
          where: {
            vendorId,
            ...(createdAt ? { createdAt } : {}),
          },
          take: 500,
          select: {
            id: true,
            poCode: true,
            netPayableAmount: true,
            issuedAt: true,
            status: true,
            rfq: { select: { rfqCode: true, category: true, currency: true } },
          },
        }),
        prisma.negotiation.findMany({
          where: {
            vendorId,
            ...(createdAt ? { createdAt } : {}),
          },
          take: 500,
          select: {
            id: true,
            status: true,
            createdAt: true,
            updatedAt: true,
            rfq: { select: { rfqCode: true, title: true } },
            _count: { select: { messages: true } },
          },
        }),
        prisma.budgetTransaction.findMany({
          where: {
            type: "SPEND",
            purchaseOrder: { vendorId },
            ...(createdAt ? { occurredAt: createdAt } : {}),
          },
          take: 500,
          select: {
            amount: true,
            occurredAt: true,
            category: true,
            purchaseOrderId: true,
            purchaseOrder: {
              select: {
                id: true,
                poCode: true,
                netPayableAmount: true,
                issuedAt: true,
                status: true,
                rfq: { select: { rfqCode: true, category: true, currency: true } },
              },
            },
          },
          orderBy: { occurredAt: "desc" },
        }),
      ]);

    const [invitationCount, quotationCount, rankingCount, purchaseOrderCount, negotiationCount, spendTransactionCount] = await Promise.all([
      prisma.rfqVendor.count({ where: rfqVendorWhere }),
      prisma.quotation.count({ where: { vendorId, ...(createdAt ? { createdAt } : {}) } }),
      prisma.bidRanking.count({ where: { vendorId, OR: [{ publishedAt: { not: null } }, { rfq: { awardedVendorId: vendorId } }] } }),
      prisma.purchaseOrder.count({ where: { vendorId, ...(createdAt ? { createdAt } : {}) } }),
      prisma.negotiation.count({ where: { vendorId, ...(createdAt ? { createdAt } : {}) } }),
      prisma.budgetTransaction.count({ where: { type: "SPEND", purchaseOrder: { vendorId }, ...(createdAt ? { occurredAt: createdAt } : {}) } }),
    ]);

    return {
      invitations,
      quotations,
      rankings,
      purchaseOrders,
      negotiations,
      spendTransactions,
      counts: { invitations: invitationCount, quotations: quotationCount, rankings: rankingCount, purchaseOrders: purchaseOrderCount, negotiations: negotiationCount, spendTransactions: spendTransactionCount },
    };
  },
};
