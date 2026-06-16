import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { assertBuyer, assertBuyerCanAward } from "@/modules/shared/lib/guards.mts";
import { prisma } from "@/lib/prisma.mts";

export type PendingApprovalItem = {
  rfqId: string;
  rfqCode: string;
  title: string;
  status: string;
  approvalType: "RANKINGS" | "AWARD" | "PO_ISSUE";
  label: string;
  actionUrl: string;
  poId?: string;
  poCode?: string;
};

class ApprovalService {
  async listPending(actor: JWTPayload): Promise<PendingApprovalItem[]> {
    assertBuyer(actor);
    const items: PendingApprovalItem[] = [];

    if (actor.buyerPermission === "PROCUREMENT_ADMIN") {
      const awardPending = await prisma.rfq.findMany({
        where: { status: "AWARD_RECOMMENDATION" },
        select: { id: true, rfqCode: true, title: true, status: true },
        orderBy: { rankingsApprovedAt: "desc" },
        take: 50,
      });

      for (const rfq of awardPending) {
        items.push({
          rfqId: rfq.id,
          rfqCode: rfq.rfqCode,
          title: rfq.title,
          status: rfq.status,
          approvalType: "AWARD",
          label: "Award decision pending",
          actionUrl: `/buyer/bids/${rfq.id}?tab=evaluation`,
        });
      }

      const draftPos = await prisma.purchaseOrder.findMany({
        where: { status: "DRAFT" },
        select: {
          id: true,
          poCode: true,
          rfq: { select: { id: true, rfqCode: true, title: true, status: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      });

      for (const po of draftPos) {
        items.push({
          rfqId: po.rfq.id,
          rfqCode: po.rfq.rfqCode,
          title: po.rfq.title,
          status: po.rfq.status,
          approvalType: "PO_ISSUE",
          label: `Issue PO ${po.poCode}`,
          actionUrl: `/buyer/bids/${po.rfq.id}?tab=purchaseOrders`,
          poId: po.id,
          poCode: po.poCode,
        });
      }

      const rankingsReady = await prisma.rfq.findMany({
        where: {
          status: { in: ["EVALUATION", "RE_EVALUATION", "FINAL_EVALUATION"] },
          rankingsApprovedAt: null,
          bidRankings: { some: {} },
        },
        select: { id: true, rfqCode: true, title: true, status: true },
        orderBy: { updatedAt: "desc" },
        take: 50,
      });

      for (const rfq of rankingsReady) {
        items.push({
          rfqId: rfq.id,
          rfqCode: rfq.rfqCode,
          title: rfq.title,
          status: rfq.status,
          approvalType: "RANKINGS",
          label: "Approve evaluation rankings",
          actionUrl: `/buyer/bids/${rfq.id}?tab=evaluation`,
        });
      }
    } else {
      const awaitingAdmin = await prisma.rfq.findMany({
        where: {
          status: "EVALUATION",
          rankingsApprovedAt: null,
          bidRankings: { some: {} },
        },
        select: { id: true, rfqCode: true, title: true, status: true },
        take: 20,
      });

      for (const rfq of awaitingAdmin) {
        items.push({
          rfqId: rfq.id,
          rfqCode: rfq.rfqCode,
          title: rfq.title,
          status: rfq.status,
          approvalType: "RANKINGS",
          label: "Rankings ready — awaiting admin approval",
          actionUrl: `/buyer/bids/${rfq.id}?tab=evaluation`,
        });
      }
    }

    return items;
  }

  async summary(actor: JWTPayload) {
    const items = await this.listPending(actor);
    return {
      total: items.length,
      byType: {
        rankings: items.filter((i) => i.approvalType === "RANKINGS").length,
        award: items.filter((i) => i.approvalType === "AWARD").length,
        poIssue: items.filter((i) => i.approvalType === "PO_ISSUE").length,
      },
      items: items.slice(0, 10),
    };
  }
}

export const approvalService = new ApprovalService();
