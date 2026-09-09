import type { Decimalish } from "@/modules/shared/lib/decimalish.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { AUDIT } from "@/constants/main.mts";
import { assertBuyer, assertVendor } from "@/modules/shared/lib/guards.mts";
import {
  auditFire,
  notifyFire,
  activityFire,
} from "@/modules/shared/lib/side-effects.mts";
import {
  buildEvaluatedRankings,
  getTopRanked,
  sortByRankPosition,
  VENDOR_EVALUATION_STATUS,
  type VendorEvaluationStatus,
} from "@/modules/shared/lib/evaluation-scoring.mts";
import { isRfqBiddingWindowExpired } from "@/modules/shared/lib/bidding-timer.mts";
import {
  isEvaluationPhase,
  isLeaderboardEnabled,
} from "@/modules/shared/lib/rfq-workflow.mts";
import { getL1Ranking } from "@/modules/shared/lib/bid-ranking.mts";
import {
  maskVendorLeaderboardRows,
  ownRankSnapshot,
  resolveLeaderboardVisibility,
} from "@/modules/shared/lib/leaderboard-visibility.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { prisma } from "@/lib/prisma.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import {
  quotesUnsealedForBuyer,
  sealRankingRowsForBuyer,
  vendorCanAccessRfq,
} from "@/modules/shared/lib/rfq-visibility.mts";
import { assertVendorInvited } from "@/modules/shared/lib/vendor-invitation.mts";
import { rfqRealtimeFire } from "@/modules/shared/lib/realtime-events.mts";
import { SOCKET_EVENTS } from "@/modules/realtime/types/events.mts";
import { bidRankingRepository } from "./repository.mts";
import type {
  SaveBidRankingsDtoType,
  UpdateVendorScoresDtoType,
  RejectVendorDtoType,
  DisqualifyVendorDtoType,
  OverrideRankDtoType,
  ApproveRankingsDtoType,
  PublishRankingsDtoType,
} from "./dto.mts";

class BidRankingService {
  private assertEvaluationPhase(status: string) {
    if (!isEvaluationPhase(status) && !["AWARDED", "CLOSED"].includes(status)) {
      throw new AppError(
        "Evaluation actions are only available during evaluation phases",
        400,
      );
    }
  }

  private mapSubmittedQuotations(
    quotations: Array<{
      vendorId: string;
      status: string;
      grandTotal: Decimalish;
      subtotalAmount?: Decimalish;
      deliveryLeadDays?: number | null;
      warrantyMonths?: number | null;
      isTechnicallyCompliant?: boolean | null;
      lines?: Array<{ warrantyMonths?: number | null; freightAmount?: Decimalish }>;
    }>,
  ) {
    return (quotations ?? [])
      .filter((q) => ["SUBMITTED", "REVISED"].includes(String(q.status ?? "")))
      .map((q) => ({
        vendorId: q.vendorId,
        status: q.status,
        grandTotal: q.grandTotal,
        subtotalAmount: q.subtotalAmount,
        deliveryLeadDays: q.deliveryLeadDays,
        warrantyMonths: q.warrantyMonths,
        isTechnicallyCompliant: q.isTechnicallyCompliant,
        lines: q.lines,
      }));
  }

  private async buildAndPersistRankings(
    rfqId: string,
    actor?: JWTPayload,
  ) {
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);

    const comparisonMode = rfq.commercialComparisonMode ?? "GRAND_TOTAL";
    const submitted = this.mapSubmittedQuotations(rfq.quotations ?? []);
    const existing = await bidRankingRepository.findByRfq(rfqId);
    const rankings = buildEvaluatedRankings({
      quotations: submitted,
      existing,
      requireTechnicalBid: Boolean(rfq.requireTechnicalBid),
      commercialComparisonMode: comparisonMode,
      awardedVendorId: rfq.awardedVendorId,
    });

    if (!rankings.length) {
      throw new AppError("No submitted quotations to rank", 400);
    }

    await bidRankingRepository.upsertEvaluatedMany(
      rfqId,
      { rankings },
      actor?.sub,
    );

    if (isEvaluationPhase(rfq.status) && !rfq.evaluationCompletedAt) {
      await prisma.rfq.update({
        where: { id: rfqId },
        data: { evaluationCompletedAt: new Date() },
      });
    }

    return bidRankingRepository.findByRfq(rfqId);
  }

  async computeRankings(rfqId: string, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status === "OPEN" && !quotesUnsealedForBuyer(rfq)) {
      throw new AppError(
        "Rankings are unavailable until sealed bidding closes",
        400,
      );
    }
    if (rfq.status !== "OPEN") {
      this.assertEvaluationPhase(rfq.status);
    }

    const rows = await this.buildAndPersistRankings(rfqId, actor);

    activityFire(rfqId, "Rankings recalculated", actor.name);
    auditFire({
      entityType: "BidRanking",
      entityId: rfqId,
      action: AUDIT.BID_RANKINGS_COMPUTED,
      performedByUserId: actor.sub,
      rfqId,
      description: `${rfq.rfqCode} vendor rankings computed`,
      changePayload: { count: rows.length },
      ipAddress: ip,
    });

    return sortByRankPosition(rows);
  }

  async saveRankings(
    rfqId: string,
    dto: SaveBidRankingsDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    this.assertEvaluationPhase(rfq.status);

    for (const r of dto.rankings) {
      assertVendorInvited(rfq, r.vendorId);
    }

    await bidRankingRepository.upsertMany(rfqId, dto);
    const rows = await bidRankingRepository.findByRfq(rfqId);

    auditFire({
      entityType: "BidRanking",
      entityId: rfqId,
      action: AUDIT.BID_RANKINGS_SAVED,
      performedByUserId: actor.sub,
      rfqId,
      description: `${rfq.rfqCode} rankings manually saved`,
      ipAddress: ip,
    });

    return sortByRankPosition(rows);
  }

  async getRankings(rfqId: string, actor: JWTPayload) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    const rows = await bidRankingRepository.findByRfq(rfqId);
    return sortByRankPosition(sealRankingRowsForBuyer(rows, rfq));
  }

  async getEvaluationResults(rfqId: string, actor: JWTPayload) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);

    const rankings = sortByRankPosition(
      sealRankingRowsForBuyer(await bidRankingRepository.findByRfq(rfqId), rfq),
    );
    const topRanked = getTopRanked(rankings);
    const comparisonMode = rfq.commercialComparisonMode ?? "GRAND_TOTAL";
    const quoteByVendor = new Map(
      (rfq.quotations ?? [])
        .filter((q) => ["SUBMITTED", "REVISED"].includes(String(q.status ?? "")))
        .map((q) => [q.vendorId, q]),
    );

    return {
      rfqId: rfq.id,
      rfqCode: rfq.rfqCode,
      title: rfq.title,
      status: rfq.status,
      evaluationCompletedAt: rfq.evaluationCompletedAt,
      rankingsApprovedAt: rfq.rankingsApprovedAt,
      rankingsPublishedAt: rfq.rankingsPublishedAt,
      commercialComparisonMode: comparisonMode,
      awardedVendorId: rfq.awardedVendorId,
      awardedAmount: rfq.awardedAmount,
      awardNotes: rfq.awardNotes,
      awardedAt: rfq.awardedAt,
      recommendedVendorId: topRanked?.vendorId ?? null,
      rankings: rankings.map((row) => {
        const quote = quoteByVendor.get(row.vendorId);
        if (!quotesUnsealedForBuyer(rfq)) {
          return {
            ...row,
            exGstTotal: null,
            freightTotal: null,
            gstTotal: null,
          };
        }
        const freight = (quote?.lines ?? []).reduce(
          (sum, line) => sum + (Number(line.freightAmount) || 0),
          0,
        );
        const exGst = Number(quote?.subtotalAmount ?? 0);
        const grand = Number(quote?.grandTotal ?? 0);
        return {
          ...row,
          exGstTotal: exGst,
          freightTotal: freight,
          gstTotal: Math.max(0, grand - exGst - freight),
        };
      }),
    };
  }

  async getVendorResult(
    rfqId: string,
    vendorId: string,
    vendorOrganizationId?: string | null,
  ) {
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!vendorCanAccessRfq(rfq, vendorId, vendorOrganizationId)) {
      throw new AppError("RFQ not found", 404);
    }

    const leaderboardEnabled = isLeaderboardEnabled(rfq);
    const visibility = resolveLeaderboardVisibility(rfq);
    const isLive =
      rfq.status === "OPEN" && !isRfqBiddingWindowExpired(rfq);
    const rankingRows = await bidRankingRepository.findByRfq(rfqId);
    const ranking = rankingRows.find((row) => row.vendorId === vendorId) ?? null;
    const sortedRows = sortByRankPosition(rankingRows);

    const hasVendorFeedback = Boolean(
      String(ranking?.buyerRemarks ?? "").trim() ||
        String(ranking?.rejectionReason ?? "").trim() ||
        String(ranking?.disqualifyReason ?? "").trim(),
    );

    let evaluationStatus: VendorEvaluationStatus =
      VENDOR_EVALUATION_STATUS.UNDER_EVALUATION;
    let awardStatus = "Pending";

    if (rfq.awardedVendorId === vendorId) {
      evaluationStatus = VENDOR_EVALUATION_STATUS.AWARDED;
      awardStatus = "Awarded";
    } else if (rfq.status === "CANCELLED") {
      evaluationStatus = VENDOR_EVALUATION_STATUS.NOT_SELECTED;
      awardStatus = "Cancelled";
    } else if (
      ["AWARDED", "CONTRACTING", "COMPLETED"].includes(rfq.status)
    ) {
      evaluationStatus = VENDOR_EVALUATION_STATUS.NOT_SELECTED;
      awardStatus = "Not Selected";
    } else if (ranking?.status) {
      evaluationStatus = ranking.status as VendorEvaluationStatus;
      if (ranking.status === VENDOR_EVALUATION_STATUS.AWARD_RECOMMENDED) {
        awardStatus = "Award Recommended";
      } else if (ranking.status === VENDOR_EVALUATION_STATUS.RANKED) {
        awardStatus = "Ranked";
      } else if (ranking.status === VENDOR_EVALUATION_STATUS.REJECTED) {
        awardStatus = "Rejected";
      } else if (ranking.status === VENDOR_EVALUATION_STATUS.DISQUALIFIED) {
        awardStatus = "Disqualified";
      }
    }

    const showLiveBoard =
      isLive &&
      leaderboardEnabled &&
      quotesUnsealedForBuyer(rfq) &&
      sortedRows.length > 0;
    const maskedLiveBoard = showLiveBoard
      ? maskVendorLeaderboardRows(sortedRows, vendorId, visibility)
      : null;
    const ownRank = showLiveBoard
      ? ownRankSnapshot(sortedRows, vendorId, visibility)
      : null;
    const showPublishedOwn =
      !isLive &&
      Boolean(ranking) &&
      (Boolean(ranking?.publishedAt) ||
        Boolean(rfq.awardedVendorId) ||
        ["AWARDED", "CONTRACTING", "COMPLETED"].includes(rfq.status) ||
        hasVendorFeedback);

    return {
      rfqId: rfq.id,
      rfqCode: rfq.rfqCode,
      title: rfq.title,
      rfqStatus: rfq.status,
      evaluationStatus: isLive
        ? VENDOR_EVALUATION_STATUS.UNDER_EVALUATION
        : evaluationStatus,
      awardStatus: isLive ? "Live" : awardStatus,
      leaderboardEnabled,
      leaderboardVisibility: visibility,
      liveBid: isLive && leaderboardEnabled,
      rankingsPublishedAt: leaderboardEnabled ? rfq.rankingsPublishedAt : null,
      liveLeaderboard: maskedLiveBoard,
      ownRankSnapshot: ownRank,
      result:
        showLiveBoard && ranking && visibility.ownRankOnly && ownRank
          ? {
              rankPosition: ownRank.rankPosition ?? undefined,
              rankLabel: ownRank.rankLabel ?? undefined,
            }
          : showLiveBoard && ranking && !visibility.ownRankOnly
          ? {
              rankPosition: visibility.showRank ? ranking.rankPosition : undefined,
              rankLabel: visibility.showRank ? ranking.rankLabel : undefined,
            }
          : showPublishedOwn && ranking
            ? {
                rankPosition: visibility.showRank ? ranking.rankPosition : undefined,
                rankLabel: visibility.showRank ? ranking.rankLabel : undefined,
                buyerRemarks: ranking.buyerRemarks,
                rejectionReason: ranking.rejectionReason,
                disqualifyReason: ranking.disqualifyReason,
                publishedAt: ranking.publishedAt,
              }
            : null,
    };
  }

  async updateVendorScores(
    rfqId: string,
    vendorId: string,
    dto: UpdateVendorScoresDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    this.assertEvaluationPhase(rfq.status);

    const quote = rfq.quotations.find((q) => q.vendorId === vendorId);
    if (!quote) throw new AppError("Vendor has no quotation for this RFQ", 400);

    await bidRankingRepository.updateVendorEvaluation(rfqId, vendorId, {
      buyerRemarks: dto.buyerRemarks,
      quotedAmount: Number(quote.grandTotal) || 0,
      evaluatedByUserId: actor.sub,
    });

    if (String(dto.buyerRemarks ?? "").trim()) {
      const vendorUserIds =
        await vendorMemberRepository.findUserIdsByVendorIds([vendorId]);
      notifyFire(vendorUserIds, {
        title: "Buyer evaluation feedback",
        bodyText: `The buyer left remarks on your bid for ${rfq.rfqCode}`,
        actionUrl: `/vendor/bids/${rfqId}?tab=results`,
      });
    }

    const rows = await this.buildAndPersistRankings(rfqId, actor);
    auditFire({
      entityType: "BidRanking",
      entityId: rfqId,
      action: AUDIT.BID_RANKING_SCORES_UPDATED,
      performedByUserId: actor.sub,
      rfqId,
      vendorId,
      description: `Remarks updated for vendor ${vendorId}`,
      changePayload: dto,
      ipAddress: ip,
    });
    return sortByRankPosition(rows);
  }

  async rejectVendor(
    rfqId: string,
    vendorId: string,
    dto: RejectVendorDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "EVALUATION") {
      throw new AppError("Vendors can only be rejected during EVALUATION", 400);
    }
    assertVendorInvited(rfq, vendorId);

    const quote = rfq.quotations.find((q) => q.vendorId === vendorId);
    await bidRankingRepository.updateVendorEvaluation(rfqId, vendorId, {
      status: VENDOR_EVALUATION_STATUS.REJECTED,
      rejectionReason: dto.reason,
      buyerRemarks: dto.buyerRemarks,
      quotedAmount: quote ? Number(quote.grandTotal) || 0 : 0,
      evaluatedByUserId: actor.sub,
    });

    const rows = await this.buildAndPersistRankings(rfqId, actor);
    const vendorUserIds =
      await vendorMemberRepository.findUserIdsByVendorIds([vendorId]);
    notifyFire(vendorUserIds, {
      title: "Bid evaluation update",
      bodyText: `Your bid for ${rfq.rfqCode} was rejected during evaluation`,
      actionUrl: `/vendor/bids/${rfqId}?tab=results`,
    });
    auditFire({
      entityType: "BidRanking",
      entityId: rfqId,
      action: AUDIT.BID_VENDOR_REJECTED,
      performedByUserId: actor.sub,
      rfqId,
      vendorId,
      description: dto.reason,
      ipAddress: ip,
    });
    activityFire(rfqId, "Vendor rejected during evaluation", actor.name, dto.reason);
    return sortByRankPosition(rows);
  }

  async disqualifyVendor(
    rfqId: string,
    vendorId: string,
    dto: DisqualifyVendorDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "EVALUATION") {
      throw new AppError(
        "Vendors can only be disqualified during EVALUATION",
        400,
      );
    }
    assertVendorInvited(rfq, vendorId);

    const quote = rfq.quotations.find((q) => q.vendorId === vendorId);
    await bidRankingRepository.updateVendorEvaluation(rfqId, vendorId, {
      status: VENDOR_EVALUATION_STATUS.DISQUALIFIED,
      disqualifyReason: dto.reason,
      buyerRemarks: dto.buyerRemarks,
      quotedAmount: quote ? Number(quote.grandTotal) || 0 : 0,
      evaluatedByUserId: actor.sub,
    });

    const rows = await this.buildAndPersistRankings(rfqId, actor);
    const vendorUserIds =
      await vendorMemberRepository.findUserIdsByVendorIds([vendorId]);
    notifyFire(vendorUserIds, {
      title: "Bid disqualified",
      bodyText: `Your bid for ${rfq.rfqCode} was disqualified: ${dto.reason}`,
      actionUrl: `/vendor/bids/${rfqId}?tab=results`,
    });
    auditFire({
      entityType: "BidRanking",
      entityId: rfqId,
      action: AUDIT.BID_VENDOR_DISQUALIFIED,
      performedByUserId: actor.sub,
      rfqId,
      vendorId,
      description: dto.reason,
      ipAddress: ip,
    });
    activityFire(
      rfqId,
      "Vendor disqualified during evaluation",
      actor.name,
      dto.reason,
    );
    return sortByRankPosition(rows);
  }

  async overrideRank(
    rfqId: string,
    vendorId: string,
    dto: OverrideRankDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "OPEN") {
      throw new AppError("Rank can only be overridden while bidding is open", 400);
    }
    if (!quotesUnsealedForBuyer(rfq)) {
      throw new AppError(
        "Rank override is unavailable until sealed bidding closes",
        400,
      );
    }
    assertVendorInvited(rfq, vendorId);

    await bidRankingRepository.updateVendorEvaluation(rfqId, vendorId, {
      rankPosition: dto.rankPosition,
      rankLabel: `L${dto.rankPosition}`,
      isOverridden: true,
      overrideReason: dto.overrideReason,
      evaluatedByUserId: actor.sub,
    });

    const rows = await this.buildAndPersistRankings(rfqId, actor);
    await this.emitLiveUpdate(rfqId, rfq.status, rfq.rfqCode);
    auditFire({
      entityType: "BidRanking",
      entityId: rfqId,
      action: AUDIT.BID_RANKING_OVERRIDDEN,
      performedByUserId: actor.sub,
      rfqId,
      vendorId,
      description: dto.overrideReason,
      changePayload: dto,
      ipAddress: ip,
    });
    return sortByRankPosition(rows);
  }

  async approveRankings(
    rfqId: string,
    dto: ApproveRankingsDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (
      !isEvaluationPhase(rfq.status) &&
      rfq.status !== "FINAL_EVALUATION" &&
      rfq.status !== "CLOSED"
    ) {
      throw new AppError(
        "Rankings can only be approved after bidding is closed",
        400,
      );
    }

    const rows = await bidRankingRepository.findByRfq(rfqId);
    if (!rows.length) {
      throw new AppError("Compute rankings before approval", 400);
    }

    await prisma.rfq.update({
      where: { id: rfqId },
      data: {
        ...(rfq.status === "CLOSED"
          ? {}
          : { status: "AWARD_RECOMMENDATION" }),
        rankingsApprovedAt: new Date(),
        rankingsApprovedById: actor.sub,
      },
    });

    auditFire({
      entityType: "BidRanking",
      entityId: rfqId,
      action: AUDIT.BID_RANKINGS_APPROVED,
      performedByUserId: actor.sub,
      rfqId,
      description: dto.notes ?? "Final rankings approved",
      ipAddress: ip,
    });
    activityFire(rfqId, "Rankings approved", actor.name, dto.notes);

    return this.getEvaluationResults(rfqId, actor);
  }

  async publishRankings(
    rfqId: string,
    dto: PublishRankingsDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (
      !isEvaluationPhase(rfq.status) &&
      rfq.status !== "AWARD_RECOMMENDATION" &&
      rfq.status !== "CLOSED"
    ) {
      throw new AppError(
        "Rankings can only be published after bidding is closed",
        400,
      );
    }
    if (!rfq.rankingsApprovedAt) {
      throw new AppError("Approve rankings before publishing to vendors", 400);
    }

    const publishedAt = await bidRankingRepository.markPublished(rfqId);
    await prisma.rfq.update({
      where: { id: rfqId },
      data: { rankingsPublishedAt: publishedAt },
    });

    if (dto.notifyVendors !== false && isLeaderboardEnabled(rfq)) {
      const vendorIds = rfq.invitedVendors.map((iv) => iv.vendorId);
      const vendorUserIds =
        await vendorMemberRepository.findUserIdsByVendorIds(vendorIds);
      notifyFire(vendorUserIds, {
        title: "Evaluation results published",
        bodyText: `Rankings for ${rfq.rfqCode} are now available`,
        actionUrl: `/vendor/bids/${rfqId}?tab=results`,
      });
    }

    auditFire({
      entityType: "BidRanking",
      entityId: rfqId,
      action: AUDIT.BID_RANKINGS_PUBLISHED,
      performedByUserId: actor.sub,
      rfqId,
      description: "Rankings published to vendors",
      ipAddress: ip,
    });
    activityFire(rfqId, "Rankings published to vendors", actor.name);
    rfqRealtimeFire(SOCKET_EVENTS.RFQ_UPDATED, { rfqId });

    return this.getEvaluationResults(rfqId, actor);
  }

  async listVendorResults(vendorId: string) {
    const rows = await prisma.bidRanking.findMany({
      where: {
        vendorId,
        rfq: { leaderboardEnabled: true },
        publishedAt: { not: null },
      },
      select: {
        id: true,
        rfqId: true,
        rankPosition: true,
        rankLabel: true,
        status: true,
        buyerRemarks: true,
        publishedAt: true,
        rfq: {
          select: {
            id: true,
            rfqCode: true,
            title: true,
            status: true,
            awardedVendorId: true,
            awardedAt: true,
            rankingsPublishedAt: true,
          },
        },
      },
      orderBy: { publishedAt: "desc" },
    });

    return rows.map((row) => ({
      rfqId: row.rfq.id,
      rfqCode: row.rfq.rfqCode,
      title: row.rfq.title,
      rfqStatus: row.rfq.status,
      rankPosition: row.rankPosition,
      rankLabel: row.rankLabel,
      evaluationStatus: row.status,
      buyerRemarks: row.buyerRemarks,
      publishedAt: row.publishedAt,
      awardedAt: row.rfq.awardedAt,
      isWinner: row.rfq.awardedVendorId === vendorId,
    }));
  }

  async getAwardCandidate(rfqId: string) {
    const rows = await bidRankingRepository.findByRfq(rfqId);
    return getTopRanked(rows) ?? getL1Ranking(rows);
  }

  async markAwardOutcomes(rfqId: string, awardedVendorId: string) {
    await bidRankingRepository.markAwardOutcomes(rfqId, awardedVendorId);
    const publishedAt = await bidRankingRepository.markPublished(rfqId);
    await prisma.rfq.update({
      where: { id: rfqId },
      data: { rankingsPublishedAt: publishedAt },
    });
  }

  async recalculateSilently(rfqId: string, actor?: JWTPayload) {
    try {
      await this.buildAndPersistRankings(rfqId, actor);
    } catch {
      // No submitted quotes yet
    }
  }

  async refreshLiveRanks(rfqId: string, actor?: JWTPayload) {
    const rfq = await rfqRepository.findById(rfqId);
    if (rfq && rfq.status === "OPEN" && !quotesUnsealedForBuyer(rfq)) {
      await this.emitLiveUpdate(rfqId, rfq.status, rfq.rfqCode);
      return;
    }
    await this.recalculateSilently(rfqId, actor);
    await this.emitLiveUpdate(rfqId, rfq?.status, rfq?.rfqCode);
  }

  private async emitLiveUpdate(
    rfqId: string,
    status?: string,
    rfqCode?: string,
  ) {
    rfqRealtimeFire(SOCKET_EVENTS.RFQ_UPDATED, {
      rfqId,
      rfqCode,
      status,
      updatedAt: new Date().toISOString(),
    });
  }
}

export const bidRankingService = new BidRankingService();
