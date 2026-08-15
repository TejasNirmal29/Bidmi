import { AppError } from "@/middlewares/error.middleware.mts";
import { AUDIT } from "@/constants/main.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import {
  assertBuyer,
  assertAdmin,
  assertBuyerCanAward,
} from "@/modules/shared/lib/guards.mts";
import {
  auditFire,
  notifyFire,
  activityFire,
} from "@/modules/shared/lib/side-effects.mts";
import { rfqRealtimeFire } from "@/modules/shared/lib/realtime-events.mts";
import { SOCKET_EVENTS } from "@/modules/realtime/types/events.mts";
import {
  generateRfqCode,
  inviteEmailFire,
} from "@/modules/shared/lib/code-generators.mts";
import {
  isPrivateRfq,
  isPublicOpenRfq,
  resolveBlindBidding,
  sanitizeRfqForBuyer,
  sanitizeRfqForVendor,
  pickSubmittedQuotationForVendor,
  validateCreateRfqModes,
  vendorCanAccessRfq,
} from "@/modules/shared/lib/rfq-visibility.mts";
import { bidRankingService } from "@/modules/bid-ranking/service.mts";
import { prisma } from "@/lib/prisma.mts";
import { RFQ_DETAIL_SELECT } from "@/modules/shared/prisma/selects.mts";
import { vendorRepository } from "@/modules/shared/repositories/vendor.repository.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { bidRoundRepository } from "./bid-round.repository.mts";
import {
  buildRoundComparison,
  syncBidRoundForRfqStatus,
} from "./bid-round-analytics.mts";
import { rfqRepository } from "./repository.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import { assertCategoryForDepartment } from "@/modules/shared/lib/rfq-lists.mts";
import {
  canReopenBidding,
  canReopenRfq,
} from "@/modules/shared/lib/rfq-workflow.mts";
import { assertRfqTransition } from "@/modules/shared/lib/rfq-transitions.mts";
import {
  addTimerDuration,
  hoursUntilDeadline,
} from "@/modules/shared/lib/bidding-timer.mts";
import { quotationRepository } from "@/modules/quotation/repository.mts";
import {
  buildDocumentChecklist,
  validateBuyerPackageDocuments,
} from "@/modules/quotation/quotation-document-compliance.mts";
import { DocumentRequirementAudience } from "@/constants/rfq-options.mts";
import type {
  CreateRfqDtoType,
  UpdateRfqDtoType,
  RfqListQueryDtoType,
  ReopenBiddingDtoType,
  ReopenRfqDtoType,
  AwardRfqDtoType,
  CancelRfqDtoType,
  InviteVendorDtoType,
  AddRfqAttachmentDtoType,
  UpsertRfqLineItemsDtoType,
} from "./dto.mts";

function emitRfqSocketEvent(
  rfqId: string,
  rfq: { rfqCode: string; title: string; status: string },
  event:
    | typeof SOCKET_EVENTS.RFQ_PUBLISHED
    | typeof SOCKET_EVENTS.RFQ_UPDATED
    | typeof SOCKET_EVENTS.RFQ_CLOSED
    | typeof SOCKET_EVENTS.RFQ_AWARDED
    | typeof SOCKET_EVENTS.RFQ_CANCELLED
    | typeof SOCKET_EVENTS.RFQ_DELETED,
): void {
  rfqRealtimeFire(event, {
    rfqId,
    rfqCode: rfq.rfqCode,
    title: rfq.title,
    status: rfq.status,
    updatedAt: new Date().toISOString(),
  });
}

class RfqService {
  async listRfqs(query: RfqListQueryDtoType, actor: JWTPayload) {
    assertBuyer(actor);
    const createdById =
      actor.buyerPermission === "VIEWER" ? undefined : undefined; // VIEWER sees all — remove restriction if scoping needed
    return rfqRepository.findAll({ ...query, createdById });
  }

  async getRfq(id: string, actor: JWTPayload) {
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);

    if (actor.actorType === "VENDOR") {
      if (!vendorCanAccessRfq(rfq, actor.vendorId!)) {
        throw new AppError("Forbidden: you are not invited to this RFQ", 403);
      }

      const invited = rfq.invitedVendors.find(
        (iv) => iv.vendorId === actor.vendorId,
      );
      if (invited && !invited.firstViewedAt) {
        void rfqRepository
          .markInvitationViewed(id, actor.vendorId!)
          .catch(() => null);
      }

      return sanitizeRfqForVendor(rfq, actor.vendorId!);
    }

    return sanitizeRfqForBuyer(rfq);
  }

  async createRfq(dto: CreateRfqDtoType, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    if (actor.buyerPermission === "VIEWER") {
      throw new AppError("Forbidden: viewers cannot create RFQs", 403);
    }

    if (dto.isMultiRoundNegotiation && dto.negotiationMaxRounds === undefined) {
      throw new AppError(
        "negotiationMaxRounds is required when multi-round negotiation is enabled",
        400,
      );
    }

    try {
      validateCreateRfqModes({
        rfqType: dto.rfqType,
        vendorSelectionMode: dto.vendorSelectionMode,
        invitedVendorIds: dto.invitedVendorIds,
      });
    } catch (err) {
      throw new AppError(
        err instanceof Error ? err.message : "Invalid RFQ configuration",
        400,
      );
    }

    const lists = await platformConfigRepository.getRfqLists();
    assertCategoryForDepartment(
      lists.departmentCategories,
      dto.requestingDept,
      dto.category,
    );

    const vendorIdsToValidate =
      dto.invitedVendorIds.length > 0 ? dto.invitedVendorIds : [];
    const vendorChecks = await Promise.all(
      vendorIdsToValidate.map((id) => vendorRepository.findActiveById(id)),
    );
    const badVendor = vendorChecks.findIndex((v) => !v);
    if (badVendor !== -1) {
      throw new AppError(
        `Vendor ${vendorIdsToValidate[badVendor]} not found or not active`,
        400,
      );
    }

    const rfqCode = await generateRfqCode();
    const isBlindBidding = resolveBlindBidding({
      vendorSelectionMode: dto.vendorSelectionMode,
      isBlindBidding: dto.isBlindBidding,
    });

    const rfq = await rfqRepository.create({
      rfqCode,
      title: dto.title,
      category: dto.category,
      requestingDept: dto.requestingDept,
      projectReference: dto.projectReference,
      currency: dto.currency,
      deliveryLocation: dto.deliveryLocation,
      description: dto.description,
      submissionDeadline: dto.submissionDeadline,
      expectedDelivery: dto.expectedDelivery,
      allowQuotationRevisions: dto.allowQuotationRevisions,
      allowClarifications: dto.allowClarifications,
      isBlindBidding,
      isMultiRoundNegotiation: dto.isMultiRoundNegotiation,
      negotiationMaxRounds: dto.negotiationMaxRounds,
      requireTechnicalBid: dto.requireTechnicalBid,
      technicalScoreWeight: dto.technicalScoreWeight,
      commercialScoreWeight: dto.commercialScoreWeight,
      maxBidRounds: dto.maxBidRounds,
      leaderboardEnabled: dto.leaderboardEnabled ?? true,
      commercialComparisonMode: dto.commercialComparisonMode,
      rfqType: dto.rfqType,
      vendorSelectionMode: dto.vendorSelectionMode,
      invitedVendorIds: dto.invitedVendorIds,
      budgetAmount: dto.budgetAmount,
      lineItems: dto.lineItems,
      attachments: dto.attachments,
      documentRequirements: dto.documentRequirements,
      timerDurationValue: dto.timerDurationValue,
      timerDurationUnit: dto.timerDurationUnit,
      createdById: actor.sub,
      createdBy: { name: actor.name },
    });

    auditFire({
      entityType: "Rfq",
      entityId: rfq.id,
      action: "Rfq.Created",
      performedByUserId: actor.sub,
      rfqId: rfq.id,
      description: `${rfqCode} created as DRAFT by ${actor.name}`,
      ipAddress: ip,
    });

    return rfq;
  }

  async updateRfq(
    id: string,
    dto: UpdateRfqDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);

    const evaluationStatuses = [
      "EVALUATION",
      "NEGOTIATION",
      "AWARD_RECOMMENDATION",
      "RE_EVALUATION",
      "FINAL_EVALUATION",
    ] as const;
    const dtoKeys = Object.keys(dto).filter(
      (k) => dto[k as keyof UpdateRfqDtoType] !== undefined,
    );
    const isComparisonModeOnly =
      dtoKeys.length === 1 && dtoKeys[0] === "commercialComparisonMode";

    if (
      isComparisonModeOnly &&
      evaluationStatuses.includes(
        rfq.status as (typeof evaluationStatuses)[number],
      )
    ) {
      if (rfq.rankingsPublishedAt) {
        throw new AppError(
          "Commercial comparison mode cannot be changed after rankings are published",
          400,
        );
      }
      const updated = await rfqRepository.update(id, {
        commercialComparisonMode: dto.commercialComparisonMode,
      });
      auditFire({
        entityType: "Rfq",
        entityId: id,
        action: "Rfq.EvaluationSettingsUpdated",
        performedByUserId: actor.sub,
        rfqId: id,
        description: `${rfq.rfqCode} comparison mode → ${dto.commercialComparisonMode}`,
        ipAddress: ip,
      });
      emitRfqSocketEvent(id, updated, SOCKET_EVENTS.RFQ_UPDATED);
      return updated;
    }

    if (rfq.status !== "DRAFT") {
      throw new AppError("RFQ can only be edited in DRAFT status", 400);
    }
    if (
      actor.buyerPermission === "PROCUREMENT_STAFF" &&
      rfq.createdById !== actor.sub
    ) {
      throw new AppError("Forbidden: you can only edit your own RFQs", 403);
    }

    const nextType = dto.rfqType ?? rfq.rfqType;
    const nextMode = dto.vendorSelectionMode ?? rfq.vendorSelectionMode;
    const nextInvited =
      dto.invitedVendorIds ??
      (rfq.invitedVendors ?? []).map((v: { vendorId: string }) => v.vendorId);

    if (
      dto.rfqType !== undefined ||
      dto.vendorSelectionMode !== undefined ||
      dto.invitedVendorIds !== undefined
    ) {
      try {
        validateCreateRfqModes({
          rfqType: String(nextType),
          vendorSelectionMode: String(nextMode),
          invitedVendorIds: nextInvited,
        });
      } catch (err) {
        throw new AppError(
          err instanceof Error ? err.message : "Invalid RFQ mode configuration",
          400,
        );
      }
    }

    const nextDept = dto.requestingDept ?? rfq.requestingDept;
    const nextCategory = dto.category ?? rfq.category;
    if (dto.requestingDept !== undefined || dto.category !== undefined) {
      const lists = await platformConfigRepository.getRfqLists();
      assertCategoryForDepartment(
        lists.departmentCategories,
        nextDept,
        nextCategory,
      );
    }

    const updated = await rfqRepository.update(id, dto);

    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: "Rfq.Updated",
      performedByUserId: actor.sub,
      rfqId: id,
      description: `${rfq.rfqCode} updated`,
      ipAddress: ip,
    });

    emitRfqSocketEvent(id, updated, SOCKET_EVENTS.RFQ_UPDATED);

    return updated;
  }

  async publishRfq(id: string, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "DRAFT") {
      throw new AppError("Only DRAFT RFQs can be published", 400);
    }
    assertRfqTransition(rfq.status, "PUBLISHED", "publish");
    if (!rfq.lineItems.length) {
      throw new AppError("Add at least one line item before publishing", 400);
    }
    if (
      isPrivateRfq(rfq) &&
      !isPublicOpenRfq(rfq) &&
      !rfq.invitedVendors.length
    ) {
      throw new AppError("Invite at least one vendor before publishing", 400);
    }

    const missingBuyerDocs = validateBuyerPackageDocuments(
      rfq.documentRequirements ?? [],
      rfq.attachments ?? [],
    );
    if (missingBuyerDocs.length) {
      throw new AppError(
        "Missing required buyer package documents before publish",
        400,
        { missing: missingBuyerDocs },
      );
    }

    const updated = await rfqRepository.publish(id);
    await bidRoundRepository.ensureInitialRound(id, updated.publishedAt ?? new Date());

    activityFire(id, "RFQ Published", actor.name);
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: "Rfq.Published",
      performedByUserId: actor.sub,
      rfqId: id,
      description: `${rfq.rfqCode} published`,
      ipAddress: ip,
    });

    // Notify invited vendors
    const vendorUserIds = await vendorMemberRepository.findUserIdsByVendorIds(
      rfq.invitedVendors.map((iv) => iv.vendorId),
    );

    notifyFire(vendorUserIds, {
      title: "New RFQ Invitation",
      bodyText: `You have been invited to bid on ${rfq.rfqCode}: ${rfq.title}`,
      actionUrl: `/vendor/bids/${id}`,
    });

    inviteEmailFire(
      { id, rfqCode: rfq.rfqCode, title: rfq.title },
      rfq.invitedVendors.map((iv) => iv.vendorId),
    );

    emitRfqSocketEvent(id, updated, SOCKET_EVENTS.RFQ_PUBLISHED);

    return updated;
  }

  async openBidding(id: string, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "PUBLISHED") {
      throw new AppError("Only PUBLISHED RFQs can be opened for bidding", 400);
    }
    assertRfqTransition(rfq.status, "OPEN", "open bidding");

    const deadline = rfq.submissionDeadline
      ? new Date(rfq.submissionDeadline)
      : null;
    if (!deadline || deadline.getTime() <= Date.now()) {
      throw new AppError(
        "Set a submission deadline in the future before opening bidding",
        400,
      );
    }
    const hours = hoursUntilDeadline(deadline);
    const updated = await rfqRepository.open(id, {
      durationValue: hours,
      durationUnit: "HOURS",
    });

    const vendorIds = rfq.invitedVendors.map((iv) => iv.vendorId);
    if (vendorIds.length) {
      const vendorUserIds =
        await vendorMemberRepository.findUserIdsByVendorIds(vendorIds);
      notifyFire(vendorUserIds, {
        title: "Bidding is now open",
        bodyText: `You may submit quotations for ${rfq.rfqCode}: ${rfq.title}`,
        actionUrl: `/vendor/bids/${id}`,
      });
    }

    activityFire(id, "Bidding Opened", actor.name);
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: "Rfq.BiddingOpened",
      performedByUserId: actor.sub,
      rfqId: id,
      ipAddress: ip,
    });

    emitRfqSocketEvent(id, updated, SOCKET_EVENTS.RFQ_UPDATED);

    return updated;
  }

  async reopenBidding(
    id: string,
    dto: ReopenBiddingDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyerCanAward(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!canReopenBidding(rfq.status)) {
      throw new AppError(
        "Bidding can only be reopened from evaluation, closed, awarded, or published stages",
        400,
      );
    }

    const nextRound = (rfq.currentBidRound ?? 1) + 1;
    if (rfq.maxBidRounds && nextRound > rfq.maxBidRounds) {
      throw new AppError(
        `Maximum bid rounds (${rfq.maxBidRounds}) reached for this RFQ`,
        400,
      );
    }

    await rfqRepository.startNewBidRound(id, {
      durationValue: dto.durationValue,
      durationUnit: dto.durationUnit,
      nextRound,
      reason: dto.reason,
      reopenedByUserId: actor.sub,
      submissionDeadline:
        dto.submissionDeadline ??
        addTimerDuration(new Date(), dto.durationValue, dto.durationUnit),
      isBafoRound: dto.isBafoRound ?? false,
    });

    const updated = await rfqRepository.findById(id);
    if (!updated) throw new AppError("RFQ not found", 404);

    const vendorIds = rfq.invitedVendors.map((iv) => iv.vendorId);
    const vendorUserIds =
      await vendorMemberRepository.findUserIdsByVendorIds(vendorIds);
    notifyFire(vendorUserIds, {
      title: `Bid Round ${nextRound} opened`,
      bodyText: `${rfq.rfqCode} — submit a new quotation for round ${nextRound}`,
      actionUrl: `/vendor/bids/${id}`,
    });

    activityFire(
      id,
      `Bid Round ${nextRound} opened (${dto.durationValue} ${dto.durationUnit.toLowerCase()})`,
      actor.name,
      dto.reason,
    );
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: AUDIT.RFQ_BIDDING_REOPENED,
      performedByUserId: actor.sub,
      rfqId: id,
      description: dto.reason ?? `Bid round ${nextRound} opened`,
      changePayload: {
        roundNumber: nextRound,
        durationValue: dto.durationValue,
        durationUnit: dto.durationUnit,
      },
      ipAddress: ip,
    });

    emitRfqSocketEvent(id, updated, SOCKET_EVENTS.RFQ_UPDATED);
    return updated;
  }

  async reopenRfq(
    id: string,
    dto: ReopenRfqDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyerCanAward(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!canReopenRfq(rfq.status)) {
      throw new AppError(
        "Reopen RFQ is only allowed after evaluation or award",
        400,
      );
    }

    const activePo = await prisma.purchaseOrder.findFirst({
      where: {
        rfqId: id,
        status: { notIn: ["CANCELLED", "SUPERSEDED"] },
      },
      select: { poCode: true, status: true },
    });
    if (activePo) {
      throw new AppError(
        `Cancel purchase order ${activePo.poCode} (${activePo.status}) before reopening this RFQ`,
        409,
      );
    }

    const updated = await rfqRepository.reopenForReevaluation(id);
    await bidRankingService.recalculateSilently(id, actor);

    activityFire(id, "RFQ reopened for re-evaluation", actor.name, dto.reason);
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: AUDIT.RFQ_REOPENED_FOR_REEVALUATION,
      performedByUserId: actor.sub,
      rfqId: id,
      description: dto.reason,
      changePayload: {
        previousStatus: rfq.status,
        roundNumber: rfq.currentBidRound ?? 1,
      },
      ipAddress: ip,
    });

    emitRfqSocketEvent(id, updated, SOCKET_EVENTS.RFQ_UPDATED);
    return sanitizeRfqForBuyer(updated);
  }

  async listBidRounds(id: string, actor: JWTPayload) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    return rfqRepository.listBidRounds(id);
  }

  async compareBidRounds(id: string, actor: JWTPayload) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    return buildRoundComparison(id);
  }

  async completeRfq(id: string, actor: JWTPayload, ip?: string) {
    assertBuyerCanAward(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "CONTRACTING") {
      throw new AppError(
        "Create and send purchase orders before completing the RFQ",
        400,
      );
    }
    assertRfqTransition(rfq.status, "COMPLETED", "complete");

    const issuedPo = await prisma.purchaseOrder.findFirst({
      where: {
        rfqId: id,
        status: { in: ["ISSUED", "ACKNOWLEDGED", "DELIVERED"] },
      },
      select: { id: true },
    });
    if (!issuedPo) {
      throw new AppError(
        "Send a purchase order to the vendor before completing the RFQ",
        400,
      );
    }

    const updated = await prisma.rfq.update({
      where: { id },
      data: { status: "COMPLETED" },
      select: RFQ_DETAIL_SELECT,
    });

    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: AUDIT.RFQ_COMPLETED,
      performedByUserId: actor.sub,
      rfqId: id,
      ipAddress: ip,
    });
    activityFire(id, "RFQ completed", actor.name);
    return sanitizeRfqForBuyer(updated);
  }

  async closeBidding(id: string, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "OPEN") {
      throw new AppError("Only OPEN RFQs can be closed", 400);
    }
    assertRfqTransition(rfq.status, "CLOSED", "close bidding");

    const updated = await rfqRepository.close(id);
    await rfqRepository.closeTimer(id);
    await syncBidRoundForRfqStatus(
      id,
      rfq.currentBidRound ?? 1,
      "CLOSED",
    );

    const vendorIds = rfq.invitedVendors.map((iv) => iv.vendorId);
    if (vendorIds.length) {
      const vendorUserIds =
        await vendorMemberRepository.findUserIdsByVendorIds(vendorIds);
      notifyFire(vendorUserIds, {
        title: "Bidding closed",
        bodyText: `The submission window for ${rfq.rfqCode} has ended.`,
        actionUrl: `/vendor/bids/${id}`,
      });
    }

    activityFire(id, "Bidding closed", actor.name);
    activityFire(id, "Commercial envelope unsealed", actor.name);
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: "Rfq.Closed",
      performedByUserId: actor.sub,
      rfqId: id,
      description: `${rfq.rfqCode} closed — sealed quotes unsealed for buyer`,
      ipAddress: ip,
    });

    emitRfqSocketEvent(id, updated, SOCKET_EVENTS.RFQ_CLOSED);

    return updated;
  }

  async moveToEvaluation(id: string, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!["OPEN", "CLOSED"].includes(rfq.status)) {
      throw new AppError(
        "RFQ must be OPEN or CLOSED to move to EVALUATION",
        400,
      );
    }
    assertRfqTransition(rfq.status, "EVALUATION", "move to evaluation");

    await Promise.all([
      rfqRepository.moveToEvaluation(id),
      rfqRepository.closeTimer(id),
    ]);

    if (rfq.status === "OPEN") {
      activityFire(id, "Bidding closed", actor.name);
      activityFire(id, "Commercial envelope unsealed", actor.name);
    }

    await syncBidRoundForRfqStatus(
      id,
      rfq.currentBidRound ?? 1,
      "EVALUATION",
    );

    await bidRankingService.recalculateSilently(id, actor);

    const vendorIds = rfq.invitedVendors.map((iv) => iv.vendorId);
    const vendorUserIds =
      await vendorMemberRepository.findUserIdsByVendorIds(vendorIds);
    notifyFire(vendorUserIds, {
      title: "Evaluation started",
      bodyText: `${rfq.rfqCode} has moved to evaluation`,
      actionUrl: `/vendor/bids/${id}?tab=results`,
    });

    activityFire(id, "Moved to Evaluation", actor.name);
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: AUDIT.RFQ_MOVED_TO_EVALUATION,
      performedByUserId: actor.sub,
      rfqId: id,
      ipAddress: ip,
    });

    return rfqRepository.findById(id);
  }

  async awardRfq(
    id: string,
    dto: AwardRfqDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyerCanAward(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!["EVALUATION", "AWARD_RECOMMENDATION", "FINAL_EVALUATION", "RE_EVALUATION"].includes(rfq.status)) {
      throw new AppError(
        `RFQ must be in evaluation to be awarded (current status: ${rfq.status})`,
        400,
      );
    }
    assertRfqTransition(rfq.status, "AWARDED", "award");

    const isInvited = rfq.invitedVendors.some(
      (iv) => iv.vendorId === dto.vendorId,
    );
    if (!isInvited)
      throw new AppError("Vendor is not invited to this RFQ", 400);

    const awardedQuotation = pickSubmittedQuotationForVendor(
      rfq.quotations,
      dto.vendorId,
      rfq.currentBidRound,
    );
    if (!awardedQuotation) {
      throw new AppError("Selected vendor has not submitted a quotation", 400);
    }

    const topRanked = await bidRankingService.getAwardCandidate(id);
    if (
      topRanked &&
      topRanked.vendorId !== dto.vendorId &&
      !dto.awardNotes?.trim()
    ) {
      throw new AppError(
        "Award notes are required when awarding a vendor other than the top-ranked vendor",
        400,
      );
    }

    const updated = await rfqRepository.award(id, {
      vendorId: dto.vendorId,
      awardNotes: dto.awardNotes,
      awardedAmount: Number(awardedQuotation.grandTotal),
    });

    await bidRankingService.markAwardOutcomes(id, dto.vendorId);

    await prisma.priceRevision.updateMany({
      where: { rfqId: id, status: "PENDING" },
      data: { status: "EXPIRED", respondedAt: new Date() },
    });

    await syncBidRoundForRfqStatus(
      id,
      rfq.currentBidRound ?? 1,
      "AWARDED",
      { awardedVendorId: dto.vendorId },
    );

    activityFire(
      id,
      "RFQ Awarded",
      actor.name,
      `Awarded to vendor ${dto.vendorId}`,
    );
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: AUDIT.RFQ_AWARDED,
      performedByUserId: actor.sub,
      rfqId: id,
      vendorId: dto.vendorId,
      description: `${rfq.rfqCode} awarded`,
      changePayload: { vendorId: dto.vendorId, awardNotes: dto.awardNotes },
      ipAddress: ip,
    });

    // Notify winning vendor
    const winnerUserIds = await vendorMemberRepository.findUserIdsByVendorIds([
      dto.vendorId,
    ]);
    notifyFire(winnerUserIds, {
      title: "You have been awarded an RFQ",
      bodyText: `Congratulations! You have been selected for ${rfq.rfqCode}: ${rfq.title}`,
      actionUrl: `/vendor/bids/${id}?tab=results`,
    });

    const loserVendorIds = rfq.quotations
      .filter(
        (q) =>
          q.vendorId !== dto.vendorId &&
          (q.status === "SUBMITTED" || q.status === "REVISED"),
      )
      .map((q) => q.vendorId);
    if (loserVendorIds.length) {
      const loserUserIds =
        await vendorMemberRepository.findUserIdsByVendorIds(loserVendorIds);
      notifyFire(loserUserIds, {
        title: "RFQ not awarded",
        bodyText: `${rfq.rfqCode} has been awarded to another vendor`,
        actionUrl: `/vendor/bids/${id}?tab=results`,
      });
    }

    emitRfqSocketEvent(id, updated, SOCKET_EVENTS.RFQ_AWARDED);

    return sanitizeRfqForBuyer(updated);
  }

  async cancelRfq(
    id: string,
    dto: CancelRfqDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertAdmin(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status === "CLOSED" || rfq.status === "CANCELLED") {
      throw new AppError("RFQ is already closed or cancelled", 400);
    }
    assertRfqTransition(rfq.status, "CANCELLED", "cancel");

    const updated = await rfqRepository.cancel(id);

    const vendorIds = rfq.invitedVendors.map((iv) => iv.vendorId);
    if (vendorIds.length) {
      const vendorUserIds =
        await vendorMemberRepository.findUserIdsByVendorIds(vendorIds);
      notifyFire(vendorUserIds, {
        title: "RFQ cancelled",
        bodyText: `${rfq.rfqCode} has been cancelled${dto.reason ? `: ${dto.reason}` : ""}`,
        actionUrl: `/vendor/bids/${id}`,
      });
    }

    activityFire(id, "RFQ Cancelled", actor.name, dto.reason);
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: "Rfq.Cancelled",
      performedByUserId: actor.sub,
      rfqId: id,
      description: dto.reason ?? "Cancelled",
      ipAddress: ip,
    });

    emitRfqSocketEvent(id, updated, SOCKET_EVENTS.RFQ_CANCELLED);

    return updated;
  }

  async deleteRfq(id: string, actor: JWTPayload, ip?: string) {
    assertAdmin(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);

    const deletableStatuses = new Set([
      "DRAFT",
      "OPEN",
      "CLOSED",
      "CANCELLED",
    ]);
    if (!deletableStatuses.has(rfq.status)) {
      throw new AppError(
        "Only DRAFT, OPEN, CLOSED, or CANCELLED RFQs can be permanently deleted.",
        400,
      );
    }

    const poCount = await prisma.purchaseOrder.count({ where: { rfqId: id } });
    if (poCount > 0) {
      throw new AppError(
        "Cannot delete RFQ that has purchase orders",
        400,
      );
    }

    emitRfqSocketEvent(id, rfq, SOCKET_EVENTS.RFQ_DELETED);

    const deleted = await rfqRepository.deleteHard(id);

    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: AUDIT.RFQ_DELETED,
      performedByUserId: actor.sub,
      description: `${rfq.rfqCode} permanently deleted by ${actor.name}`,
      ipAddress: ip,
    });

    return deleted;
  }

  async inviteVendor(
    id: string,
    dto: InviteVendorDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const [rfq, vendor] = await Promise.all([
      rfqRepository.findById(id),
      vendorRepository.findActiveById(dto.vendorId),
    ]);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!vendor) throw new AppError("Vendor not found or not active", 404);
    if (["AWARDED", "CLOSED", "CANCELLED"].includes(rfq.status)) {
      throw new AppError("Cannot invite vendors to a completed RFQ", 400);
    }

    const alreadyInvited = await rfqRepository.vendorInvitationExists(
      id,
      dto.vendorId,
    );
    if (alreadyInvited) throw new AppError("Vendor is already invited", 409);

    await rfqRepository.addVendorInvitation(id, dto.vendorId);

    activityFire(id, `${vendor.tradingName} invited`, actor.name);
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: "Rfq.VendorInvited",
      performedByUserId: actor.sub,
      rfqId: id,
      vendorId: dto.vendorId,
      description: `${vendor.tradingName} invited to ${rfq.rfqCode}`,
      ipAddress: ip,
    });

    if (rfq.status !== "DRAFT") {
      const vendorUserIds = await vendorMemberRepository.findUserIdsByVendorIds(
        [dto.vendorId],
      );
      notifyFire(vendorUserIds, {
        title: "New RFQ Invitation",
        bodyText: `You have been invited to bid on ${rfq.rfqCode}: ${rfq.title}`,
        actionUrl: `/vendor/bids/${id}`,
      });
      inviteEmailFire({ id, rfqCode: rfq.rfqCode, title: rfq.title }, [
        dto.vendorId,
      ]);
    }

    return rfqRepository.findById(id);
  }

  async addAttachment(
    id: string,
    dto: AddRfqAttachmentDtoType,
    actor: JWTPayload,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (["AWARDED", "CLOSED", "CANCELLED"].includes(rfq.status)) {
      throw new AppError("Cannot add attachments to a completed RFQ", 400);
    }
    return rfqRepository.addAttachment(id, { ...dto, uploadedById: actor.sub });
  }

  async deleteAttachment(
    rfqId: string,
    attachmentId: string,
    actor: JWTPayload,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "DRAFT") {
      throw new AppError(
        "Attachments can only be deleted from DRAFT RFQs",
        400,
      );
    }
    return rfqRepository.deleteAttachment(attachmentId);
  }

  async upsertLineItems(
    id: string,
    dto: UpsertRfqLineItemsDtoType,
    actor: JWTPayload,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "DRAFT") {
      throw new AppError("Line items can only be edited on DRAFT RFQs", 400);
    }

    await rfqRepository.replaceLineItems(id, dto.lineItems);

    return rfqRepository.findById(id);
  }

  async getDocumentRequirements(id: string, actor: JWTPayload) {
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);

    const requirements = rfq.documentRequirements ?? [];

    if (actor.actorType === "VENDOR") {
      if (!vendorCanAccessRfq(rfq, actor.vendorId!)) {
        throw new AppError("Forbidden: you are not invited to this RFQ", 403);
      }

      const quotation = await quotationRepository.findByRfqAndVendor(
        id,
        actor.vendorId!,
      );

      return {
        vendorSubmission: buildDocumentChecklist(
          requirements,
          quotation?.documents ?? [],
          DocumentRequirementAudience.VENDOR_SUBMISSION,
        ),
      };
    }

    assertBuyer(actor);

    return {
      buyerPackage: buildDocumentChecklist(
        requirements,
        rfq.attachments ?? [],
        DocumentRequirementAudience.BUYER_PACKAGE,
      ),
      vendorSubmission: requirements
        .filter(
          (r) => r.audience === DocumentRequirementAudience.VENDOR_SUBMISSION,
        )
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((r) => ({
          documentType: r.documentType,
          isRequired: r.isRequired,
          isTechnical: r.isTechnical,
          sortOrder: r.sortOrder,
        })),
    };
  }
}

export const rfqService = new RfqService();
