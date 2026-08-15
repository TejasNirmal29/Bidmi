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
import {
  isEvaluationPhase,
  canReopenBidding,
  canReopenRfq,
  isLeaderboardEnabled,
} from "@/modules/shared/lib/rfq-workflow.mts";
import { getL1Ranking } from "@/modules/shared/lib/bid-ranking.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { prisma } from "@/lib/prisma.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { vendorCanAccessRfq } from "@/modules/shared/lib/rfq-visibility.mts";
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
  private currentRound(rfq: { currentBidRound?: number | null }) {
    return rfq.currentBidRound ?? 1;
  }

  private assertEvaluationPhase(status: string) {
    if (!isEvaluationPhase(status) && !["AWARDED", "CLOSED"].includes(status)) {
      throw new AppError(
        "Evaluation actions are only available during evaluation phases",
        400,
      );
    }
  }

  private async buildAndPersistRankings(
    rfqId: string,
    actor?: JWTPayload,
  ) {
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);

    const round = this.currentRound(rfq);
    const quotations = (rfq.quotations ?? []).filter(
      (q) => (q.bidRoundNumber ?? 1) === round,
    );
    const existing = await bidRankingRepository.findByRfq(rfqId, round);
    const rankings = buildEvaluatedRankings({
      quotations,
      existing,
      requireTechnicalBid: Boolean(rfq.requireTechnicalBid),
      technicalWeight: rfq.technicalScoreWeight ?? 40,
      commercialWeight: rfq.commercialScoreWeight ?? 60,
      commercialComparisonMode: rfq.commercialComparisonMode ?? "GRAND_TOTAL",
      awardedVendorId: rfq.awardedVendorId,
    });

    if (!rankings.length) {
      throw new AppError("No submitted quotations to rank", 400);
    }

    await bidRankingRepository.upsertEvaluatedMany(
      rfqId,
      round,
      { rankings },
      actor?.sub,
    );

    if (isEvaluationPhase(rfq.status) && !rfq.evaluationCompletedAt) {
      await prisma.rfq.update({
        where: { id: rfqId },
        data: { evaluationCompletedAt: new Date() },
      });
    }

    return bidRankingRepository.findByRfq(rfqId, round);
  }

  async computeRankings(rfqId: string, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    this.assertEvaluationPhase(rfq.status);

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
      const isInvited = rfq.invitedVendors.some(
        (iv) => iv.vendorId === r.vendorId,
      );
      if (!isInvited) {
        throw new AppError(
          `Vendor ${r.vendorId} is not invited to this RFQ`,
          400,
        );
      }
    }

    await bidRankingRepository.upsertMany(rfqId, this.currentRound(rfq), dto);
    const rows = await bidRankingRepository.findByRfq(
      rfqId,
      this.currentRound(rfq),
    );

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
    const rows = await bidRankingRepository.findByRfq(
      rfqId,
      this.currentRound(rfq),
    );
    return sortByRankPosition(rows);
  }

  async getEvaluationResults(rfqId: string, actor: JWTPayload) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);

    const round = this.currentRound(rfq);
    const rankings = sortByRankPosition(
      await bidRankingRepository.findByRfq(rfqId, round),
    );
    const topRanked = getTopRanked(rankings);

    return {
      rfqId: rfq.id,
      rfqCode: rfq.rfqCode,
      title: rfq.title,
      status: rfq.status,
      evaluationCompletedAt: rfq.evaluationCompletedAt,
      rankingsApprovedAt: rfq.rankingsApprovedAt,
      rankingsPublishedAt: rfq.rankingsPublishedAt,
      technicalScoreWeight: rfq.technicalScoreWeight ?? 40,
      commercialScoreWeight: rfq.commercialScoreWeight ?? 60,
      commercialComparisonMode: rfq.commercialComparisonMode ?? "GRAND_TOTAL",
      awardedVendorId: rfq.awardedVendorId,
      awardedAmount: rfq.awardedAmount,
      awardNotes: rfq.awardNotes,
      awardedAt: rfq.awardedAt,
      recommendedVendorId: topRanked?.vendorId ?? null,
      rankings,
    };
  }

  async getVendorResult(rfqId: string, vendorId: string) {
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!vendorCanAccessRfq(rfq, vendorId)) {
      throw new AppError("RFQ not found", 404);
    }

    const round = this.currentRound(rfq);
    const leaderboardEnabled = isLeaderboardEnabled(rfq);
    const ranking = leaderboardEnabled
      ? await bidRankingRepository.findPublishedForVendor(
          rfqId,
          vendorId,
          round,
        )
      : null;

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

    return {
      rfqId: rfq.id,
      rfqCode: rfq.rfqCode,
      title: rfq.title,
      rfqStatus: rfq.status,
      currentBidRound: round,
      evaluationStatus,
      awardStatus,
      leaderboardEnabled,
      rankingsPublishedAt: leaderboardEnabled ? rfq.rankingsPublishedAt : null,
      result: ranking
        ? {
            rankPosition: ranking.rankPosition,
            rankLabel: ranking.rankLabel,
            technicalScore: ranking.technicalScore,
            commercialScore: ranking.commercialScore,
            totalScore: ranking.totalScore,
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

    const round = this.currentRound(rfq);
    const quote = rfq.quotations.find(
      (q) => q.vendorId === vendorId && (q.bidRoundNumber ?? 1) === round,
    );
    if (!quote) throw new AppError("Vendor has no quotation for this RFQ", 400);

    await bidRankingRepository.updateVendorEvaluation(rfqId, vendorId, round, {
      technicalScore: dto.technicalScore,
      commercialScore: dto.commercialScore,
      buyerRemarks: dto.buyerRemarks,
      quotedAmount: Number(quote.grandTotal) || 0,
      evaluatedByUserId: actor.sub,
    });

    const rows = await this.buildAndPersistRankings(rfqId, actor);
    auditFire({
      entityType: "BidRanking",
      entityId: rfqId,
      action: AUDIT.BID_RANKING_SCORES_UPDATED,
      performedByUserId: actor.sub,
      rfqId,
      vendorId,
      description: `Scores updated for vendor ${vendorId}`,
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

    const round = this.currentRound(rfq);
    const quote = rfq.quotations.find(
      (q) => q.vendorId === vendorId && (q.bidRoundNumber ?? 1) === round,
    );
    await bidRankingRepository.updateVendorEvaluation(rfqId, vendorId, round, {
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

    const round = this.currentRound(rfq);
    const quote = rfq.quotations.find(
      (q) => q.vendorId === vendorId && (q.bidRoundNumber ?? 1) === round,
    );
    await bidRankingRepository.updateVendorEvaluation(rfqId, vendorId, round, {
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
    this.assertEvaluationPhase(rfq.status);

    const round = this.currentRound(rfq);
    await bidRankingRepository.updateVendorEvaluation(rfqId, vendorId, round, {
      rankPosition: dto.rankPosition,
      rankLabel: `L${dto.rankPosition}`,
      isOverridden: true,
      overrideReason: dto.overrideReason,
      evaluatedByUserId: actor.sub,
    });

    const rows = await this.buildAndPersistRankings(rfqId, actor);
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
    if (!isEvaluationPhase(rfq.status) && rfq.status !== "FINAL_EVALUATION") {
      throw new AppError(
        "Rankings can only be approved during evaluation",
        400,
      );
    }

    const round = this.currentRound(rfq);
    const rows = await bidRankingRepository.findByRfq(rfqId, round);
    if (!rows.length) {
      throw new AppError("Compute rankings before approval", 400);
    }

    await prisma.rfq.update({
      where: { id: rfqId },
      data: {
        status: "AWARD_RECOMMENDATION",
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
      rfq.status !== "AWARD_RECOMMENDATION"
    ) {
      throw new AppError(
        "Rankings can only be published during evaluation",
        400,
      );
    }
    if (!rfq.rankingsApprovedAt) {
      throw new AppError("Approve rankings before publishing to vendors", 400);
    }

    const round = this.currentRound(rfq);
    const publishedAt = await bidRankingRepository.markPublished(rfqId, round);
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
        technicalScore: true,
        commercialScore: true,
        totalScore: true,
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
      technicalScore: row.technicalScore,
      commercialScore: row.commercialScore,
      totalScore: row.totalScore,
      evaluationStatus: row.status,
      buyerRemarks: row.buyerRemarks,
      publishedAt: row.publishedAt,
      awardedAt: row.rfq.awardedAt,
      isWinner: row.rfq.awardedVendorId === vendorId,
    }));
  }

  /** Used by award flow — returns L1/top ranked vendor from saved rankings. */
  async getAwardCandidate(rfqId: string) {
    const rfq = await rfqRepository.findById(rfqId);
    const round = rfq ? this.currentRound(rfq) : 1;
    const rows = await bidRankingRepository.findByRfq(rfqId, round);
    return getTopRanked(rows) ?? getL1Ranking(rows);
  }

  async markAwardOutcomes(rfqId: string, awardedVendorId: string) {
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) return;
    const round = this.currentRound(rfq);
    await bidRankingRepository.markAwardOutcomes(rfqId, round, awardedVendorId);
    const publishedAt = await bidRankingRepository.markPublished(rfqId, round);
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
}

export const bidRankingService = new BidRankingService();
