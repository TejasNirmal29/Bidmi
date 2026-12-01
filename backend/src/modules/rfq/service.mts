import { AppError } from "@/middlewares/error.middleware.mts";
import { AUDIT } from "@/constants/main.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import {
  assertBuyer,
  assertAdmin,
  assertBuyerCanAward,
  assertBuyerCanWrite,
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
  validateCreateRfqModes,
  vendorCanAccessRfq,
} from "@/modules/shared/lib/rfq-visibility.mts";
import { assertUploaderOwnedFile } from "@/modules/upload/upload-access.mts";
import { bidRankingService } from "@/modules/bid-ranking/service.mts";
import { assertAndConsumeMonthlyBidQuota } from "@/lib/planLimits.mts";
import { prisma } from "@/lib/prisma.mts";
import { hasFeature } from "@/lib/planLimits.mts";
import { RFQ_DETAIL_SELECT } from "@/modules/shared/prisma/selects.mts";
import { vendorRepository } from "@/modules/shared/repositories/vendor.repository.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { rfqRepository } from "./repository.mts";
import { negotiationRepository } from "@/modules/negotiation/repository.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import { assertCategoryForDepartment } from "@/modules/shared/lib/rfq-lists.mts";
import {
  canCancelRfq,
  canDeleteRfq,
  canEditRfq,
  canReopenBidding,
  canReopenRfq,
} from "@/modules/shared/lib/rfq-workflow.mts";
import { assertRfqTransition } from "@/modules/shared/lib/rfq-transitions.mts";
import { sanitizeRichText } from "@/modules/shared/lib/html-sanitize.mts";
import {
  hasNegotiationFieldUpdate,
  normalizeNegotiationSettings,
} from "@/modules/shared/lib/negotiation-rounds.mts";
import {
  hoursUntilDeadline,
  isRfqBiddingWindowExpired,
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
  ReopenRfqDtoType,
  AwardRfqDtoType,
  CancelRfqDtoType,
  InviteVendorDtoType,
  AddRfqAttachmentDtoType,
  UpsertRfqLineItemsDtoType,
} from "./dto.mts";

/** Retry create only when the compound org+rfqCode unique index collides. */
function isRfqCodeUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  if (!("code" in err) || (err as { code?: string }).code !== "P2002") {
    return false;
  }
  const target = (err as { meta?: { target?: string | string[] } }).meta
    ?.target;
  if (!target) return false;
  const fields = (Array.isArray(target) ? target : [target]).map(String);
  return fields.some(
    (f) => f === "rfqCode" || f.includes("rfqCode") || f.includes("organizationId_rfqCode"),
  );
}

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
  options?: { vendorIds?: string[] },
): void {
  rfqRealtimeFire(
    event,
    {
      rfqId,
      rfqCode: rfq.rfqCode,
      title: rfq.title,
      status: rfq.status,
      updatedAt: new Date().toISOString(),
    },
    options,
  );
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
      if (
          !vendorCanAccessRfq(rfq, actor.vendorId!, actor.organizationId)
        ) {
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
    assertBuyerCanWrite(actor);

    for (const attachment of dto.attachments ?? []) {
      assertUploaderOwnedFile(attachment.fileUrl, actor.sub);
    }

    if (dto.isMultiRoundNegotiation && dto.negotiationMaxRounds === undefined) {
      throw new AppError(
        "negotiationMaxRounds is required when multi-round negotiation is enabled",
        400,
      );
    }

    let negotiationSettings: ReturnType<typeof normalizeNegotiationSettings>;
    try {
      negotiationSettings = normalizeNegotiationSettings(dto);
    } catch (err) {
      throw new AppError(
        err instanceof Error ? err.message : "Invalid negotiation settings",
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
    const badVendor = vendorChecks.findIndex(
      (v) => !v || v.organizationId !== actor.organizationId,
    );
    if (badVendor !== -1) {
      throw new AppError(
        `Vendor ${vendorIdsToValidate[badVendor]} not found or not active`,
        400,
      );
    }

    const isBlindBidding = resolveBlindBidding({
      vendorSelectionMode: dto.vendorSelectionMode,
      isBlindBidding: dto.isBlindBidding,
    });

    const createPayloadBase = {
      title: dto.title,
      category: dto.category,
      requestingDept: dto.requestingDept,
      projectReference: dto.projectReference,
      currency: dto.currency,
      deliveryLocation: dto.deliveryLocation,
      description: dto.description,
      termsAndConditions: sanitizeRichText(dto.termsAndConditions),
      submissionDeadline: dto.submissionDeadline,
      expectedDelivery: dto.expectedDelivery,
      allowQuotationRevisions: dto.allowQuotationRevisions,
      isBlindBidding,
      allowNegotiations: negotiationSettings.allowNegotiations,
      isMultiRoundNegotiation: negotiationSettings.isMultiRoundNegotiation,
      negotiationMaxRounds: negotiationSettings.negotiationMaxRounds,
      requireTechnicalBid: false,
      leaderboardEnabled: dto.leaderboardEnabled ?? true,
      leaderboardShowRank:
        dto.leaderboardEnabled === false
          ? true
          : dto.leaderboardShowRank !== false,
      leaderboardShowNames:
        dto.leaderboardEnabled === false
          ? false
          : dto.leaderboardShowNames === true,
      leaderboardShowPrices:
        dto.leaderboardEnabled === false
          ? true
          : dto.leaderboardShowPrices !== false,
      leaderboardOwnRankOnly:
        dto.leaderboardEnabled === false
          ? false
          : dto.leaderboardOwnRankOnly === true,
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
    };

    // Counter + insert are separate txs; rare rfqCode P2002 (counter drift /
    // manual codes) gets a bounded regenerate/retry. Other unique violations
    // must not burn sequence numbers.
    const maxCodeAttempts = 3;
    let rfq: Awaited<ReturnType<typeof rfqRepository.create>> | null = null;
    let rfqCode = "";
    for (let attempt = 1; attempt <= maxCodeAttempts; attempt += 1) {
      rfqCode = await generateRfqCode();
      try {
        rfq = await rfqRepository.create({
          ...createPayloadBase,
          rfqCode,
        });
        break;
      } catch (err) {
        const isRfqCodeClash = isRfqCodeUniqueViolation(err);
        if (!isRfqCodeClash || attempt === maxCodeAttempts) throw err;
      }
    }
    if (!rfq) throw new AppError("Unable to allocate RFQ code", 500);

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
    assertBuyerCanWrite(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);

    if (dto.attachments !== undefined) {
      const existingUrls = new Set(
        (rfq.attachments ?? []).map((attachment: { fileUrl: string }) =>
          attachment.fileUrl.trim(),
        ),
      );
      for (const attachment of dto.attachments) {
        if (!existingUrls.has(attachment.fileUrl.trim())) {
          assertUploaderOwnedFile(attachment.fileUrl, actor.sub);
        }
      }
    }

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
    const comparisonEditable =
      evaluationStatuses.includes(
        rfq.status as (typeof evaluationStatuses)[number],
      ) ||
      rfq.status === "OPEN" ||
      rfq.status === "CLOSED";

    if (isComparisonModeOnly && comparisonEditable) {
      const hasSubmittedOrRevisedQuotes = (rfq.quotations ?? []).some(
        (q) => ["SUBMITTED", "REVISED"].includes(String(q.status ?? "")),
      );
      if (hasSubmittedOrRevisedQuotes) {
        throw new AppError(
          "Commercial comparison mode cannot be changed after vendors have submitted or revised quotations.",
          400,
        );
      }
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

    if (!canEditRfq(rfq.status)) {
      throw new AppError(
        "RFQ can only be edited in DRAFT or CANCELLED status",
        400,
      );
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

    if (dto.invitedVendorIds !== undefined && dto.invitedVendorIds.length > 0) {
      const vendorChecks = await Promise.all(
        dto.invitedVendorIds.map((id) => vendorRepository.findActiveById(id)),
      );
      const badVendor = vendorChecks.findIndex(
        (v) => !v || v.organizationId !== actor.organizationId,
      );
      if (badVendor !== -1) {
        throw new AppError(
          `Vendor ${dto.invitedVendorIds[badVendor]} not found or not active`,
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

    let negotiationPatch: Partial<ReturnType<typeof normalizeNegotiationSettings>> =
      {};
    if (hasNegotiationFieldUpdate(dto)) {
      try {
        negotiationPatch = normalizeNegotiationSettings(dto, rfq);
      } catch (err) {
        throw new AppError(
          err instanceof Error ? err.message : "Invalid negotiation settings",
          400,
        );
      }
    }

    const updated = await rfqRepository.update(id, {
      ...dto,
      ...negotiationPatch,
      ...(rfq.status === "CANCELLED" ? { status: "DRAFT" as const } : {}),
      termsAndConditions:
        dto.termsAndConditions === undefined
          ? undefined
          : sanitizeRichText(dto.termsAndConditions) ?? null,
      requireTechnicalBid: false,
    });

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
    assertBuyerCanWrite(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "DRAFT") {
      throw new AppError("Only DRAFT RFQs can be published", 400);
    }
    assertRfqTransition(rfq.status, "OPEN", "publish");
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

    const deadline = rfq.submissionDeadline
      ? new Date(rfq.submissionDeadline)
      : null;
    if (!deadline || deadline.getTime() <= Date.now()) {
      throw new AppError(
        "Set a submission deadline in the future before publishing",
        400,
      );
    }

    const hours = hoursUntilDeadline(deadline);
    const updated = await prisma.$transaction(async (tx) => {
      if (actor.organizationId) {
        await assertAndConsumeMonthlyBidQuota(tx, actor.organizationId, id);
      }
      return rfqRepository.publishAndOpen(id, {
        durationValue: hours,
        durationUnit: "HOURS",
      }, tx);
    });

    activityFire(id, "RFQ published — bidding open", actor.name);
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: "Rfq.Published",
      performedByUserId: actor.sub,
      rfqId: id,
      description: `${rfq.rfqCode} published and opened for bidding`,
      ipAddress: ip,
    });

    const invitedVendorIds = rfq.invitedVendors.map((iv) => iv.vendorId);

    if (invitedVendorIds.length) {
      const vendorUserIds =
        await vendorMemberRepository.findUserIdsByVendorIds(invitedVendorIds);

      notifyFire(vendorUserIds, {
        title: "Bidding is open",
        bodyText: `You have been invited to bid on ${rfq.rfqCode}: ${rfq.title}. You can submit a quotation now.`,
        actionUrl: `/vendor/bids/${id}`,
      });

      // Emails go only to vendors on this RFQ's invite list (not all org vendors).
      inviteEmailFire(
        {
          id,
          rfqCode: rfq.rfqCode,
          title: rfq.title,
          submissionDeadline: rfq.submissionDeadline,
          organizationId: rfq.organizationId,
        },
        invitedVendorIds,
      );
    }

    emitRfqSocketEvent(id, updated, SOCKET_EVENTS.RFQ_PUBLISHED, {
      vendorIds: invitedVendorIds,
    });

    return updated;
  }

  async openBidding(id: string, actor: JWTPayload, ip?: string) {
    assertBuyerCanWrite(actor);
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

  async reopenRfq(
    id: string,
    dto: ReopenRfqDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyerCanAward(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);

    const biddingExpired = isRfqBiddingWindowExpired(rfq);
    const reopenBidding =
      rfq.status === "CLOSED" || (rfq.status === "OPEN" && biddingExpired);

    if (reopenBidding) {
      if (!canReopenBidding(rfq.status)) {
        throw new AppError("This RFQ cannot be reopened for bidding", 400);
      }
      if (!dto.submissionDeadline) {
        throw new AppError(
          "Set a new submission deadline to reopen bidding",
          400,
        );
      }
      const deadline = new Date(dto.submissionDeadline);
      if (deadline.getTime() <= Date.now()) {
        throw new AppError(
          "New submission deadline must be in the future",
          400,
        );
      }
      assertRfqTransition(rfq.status === "OPEN" ? "CLOSED" : rfq.status, "OPEN", "reopen bidding");

      const hours = hoursUntilDeadline(deadline);
      const updated = await rfqRepository.reopenBidding(id, {
        submissionDeadline: deadline,
        durationValue: hours,
        durationUnit: "HOURS",
      });

      activityFire(id, "Bidding reopened", actor.name, dto.reason);
      auditFire({
        entityType: "Rfq",
        entityId: id,
        action: "Rfq.BiddingReopened",
        performedByUserId: actor.sub,
        rfqId: id,
        description: dto.reason,
        changePayload: {
          previousStatus: rfq.status,
          submissionDeadline: deadline.toISOString(),
        },
        ipAddress: ip,
      });

      const vendorIds = rfq.invitedVendors.map((iv) => iv.vendorId);
      if (vendorIds.length) {
        const vendorUserIds =
          await vendorMemberRepository.findUserIdsByVendorIds(vendorIds);
        notifyFire(vendorUserIds, {
          title: "Bidding reopened",
          bodyText: `${rfq.rfqCode} is open again. Submit or revise your quotation before the new deadline.`,
          actionUrl: `/vendor/bids/${id}`,
        });
      }

      emitRfqSocketEvent(id, updated, SOCKET_EVENTS.RFQ_UPDATED);
      return sanitizeRfqForBuyer(updated);
    }

    if (!canReopenRfq(rfq.status)) {
      throw new AppError(
        "Reopen RFQ is only allowed after bidding closes, evaluation, or award",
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
      },
      ipAddress: ip,
    });

    emitRfqSocketEvent(id, updated, SOCKET_EVENTS.RFQ_UPDATED);
    return sanitizeRfqForBuyer(updated);
  }

  async completeRfq(id: string, actor: JWTPayload, ip?: string) {
    assertBuyerCanAward(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);

    const purchaseOrdersEnabled = actor.organizationId
      ? await hasFeature(actor.organizationId, "purchaseOrders")
      : false;

    if (purchaseOrdersEnabled) {
      if (rfq.status !== "CONTRACTING") {
        throw new AppError(
          "Create and send purchase orders before completing the RFQ",
          400,
        );
      }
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
    } else if (rfq.status !== "AWARDED" && rfq.status !== "CONTRACTING") {
      throw new AppError(
        "Only awarded RFQs can be marked completed on this plan",
        400,
      );
    }

    assertRfqTransition(rfq.status, "COMPLETED", "complete");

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
    assertBuyerCanWrite(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "OPEN") {
      throw new AppError("Only OPEN RFQs can be closed", 400);
    }
    assertRfqTransition(rfq.status, "CLOSED", "close bidding");

    const updated = await rfqRepository.close(id);
    await rfqRepository.closeTimer(id);
    await negotiationRepository.closeOpenByRfq(id);
    await prisma.priceRevision.updateMany({
      where: { rfqId: id, status: "PENDING" },
      data: { status: "EXPIRED" },
    });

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
    assertBuyerCanWrite(actor);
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
      negotiationRepository.closeOpenByRfq(id),
      prisma.priceRevision.updateMany({
        where: { rfqId: id, status: "PENDING" },
        data: { status: "EXPIRED" },
      }),
    ]);

    if (rfq.status === "OPEN") {
      activityFire(id, "Bidding closed", actor.name);
      activityFire(id, "Commercial envelope unsealed", actor.name);
    }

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
    let rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);

    if (rfq.status === "OPEN" && isRfqBiddingWindowExpired(rfq)) {
      assertRfqTransition(rfq.status, "CLOSED", "close bidding");
      await rfqRepository.close(id);
      await rfqRepository.closeTimer(id);
      await negotiationRepository.closeOpenByRfq(id);
      await prisma.priceRevision.updateMany({
        where: { rfqId: id, status: "PENDING" },
        data: { status: "EXPIRED" },
      });
      rfq = { ...rfq, status: "CLOSED" };
    }

    const awardable = [
      "CLOSED",
      "EVALUATION",
      "AWARD_RECOMMENDATION",
      "FINAL_EVALUATION",
      "RE_EVALUATION",
    ];
    if (!awardable.includes(rfq.status)) {
      throw new AppError(
        `RFQ must be closed to be awarded (current status: ${rfq.status})`,
        400,
      );
    }
    assertRfqTransition(rfq.status, "AWARDED", "award");

    const isInvited = rfq.invitedVendors.some(
      (iv) => iv.vendorId === dto.vendorId,
    );
    if (!isInvited)
      throw new AppError("Vendor is not invited to this RFQ", 400);

    const awardedQuotation = rfq.quotations.find(
      (q) =>
        q.vendorId === dto.vendorId &&
        (q.status === "SUBMITTED" || q.status === "REVISED"),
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
    if (rfq.status === "CANCELLED") {
      throw new AppError("RFQ is already cancelled", 400);
    }
    if (!canCancelRfq(rfq.status)) {
      throw new AppError("This RFQ cannot be cancelled", 400);
    }
    assertRfqTransition(rfq.status, "CANCELLED", "cancel");

    const activePo = await prisma.purchaseOrder.findFirst({
      where: {
        rfqId: id,
        status: { notIn: ["CANCELLED", "SUPERSEDED"] },
      },
      select: { poCode: true, status: true },
    });
    if (activePo) {
      throw new AppError(
        `Cancel purchase order ${activePo.poCode} (${activePo.status}) before cancelling this RFQ`,
        409,
      );
    }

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

    if (!canDeleteRfq(rfq.status)) {
      throw new AppError(
        "Only DRAFT or CANCELLED RFQs can be permanently deleted.",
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
    assertBuyerCanWrite(actor);
    const [rfq, vendor] = await Promise.all([
      rfqRepository.findById(id),
      vendorRepository.findActiveById(dto.vendorId),
    ]);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!vendor) throw new AppError("Vendor not found or not active", 404);
    if (vendor.organizationId !== rfq.organizationId) {
      throw new AppError("Vendor not found or not active", 404);
    }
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
      inviteEmailFire(
        {
          id,
          rfqCode: rfq.rfqCode,
          title: rfq.title,
          submissionDeadline: rfq.submissionDeadline,
          organizationId: rfq.organizationId,
        },
        [dto.vendorId],
      );
    }

    return rfqRepository.findById(id);
  }

  async addAttachment(
    id: string,
    dto: AddRfqAttachmentDtoType,
    actor: JWTPayload,
  ) {
    assertBuyerCanWrite(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!canEditRfq(rfq.status)) {
      throw new AppError("Cannot add attachments to a completed RFQ", 400);
    }
    assertUploaderOwnedFile(dto.fileUrl, actor.sub);
    return rfqRepository.addAttachment(id, { ...dto, uploadedById: actor.sub });
  }

  async deleteAttachment(
    rfqId: string,
    attachmentId: string,
    actor: JWTPayload,
  ) {
    assertBuyerCanWrite(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!canEditRfq(rfq.status)) {
      throw new AppError(
        "Attachments can only be deleted from editable RFQs",
        400,
      );
    }
    const { count } = await rfqRepository.deleteAttachment(
      attachmentId,
      rfqId,
    );
    if (count === 0) throw new AppError("Attachment not found", 404);
    return { success: true };
  }

  async upsertLineItems(
    id: string,
    dto: UpsertRfqLineItemsDtoType,
    actor: JWTPayload,
  ) {
    assertBuyerCanWrite(actor);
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
      if (
          !vendorCanAccessRfq(rfq, actor.vendorId!, actor.organizationId)
        ) {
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
