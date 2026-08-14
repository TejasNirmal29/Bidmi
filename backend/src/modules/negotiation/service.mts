import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import {
  assertBuyer,
  assertVendor,
  assertBuyerCanWrite,
} from "@/modules/shared/lib/guards.mts";
import {
  auditFire,
  notifyFire,
  activityFire,
} from "@/modules/shared/lib/side-effects.mts";
import { negotiationMessageRealtimeFire } from "@/modules/shared/lib/realtime-events.mts";
import { userRepository } from "@/modules/shared/repositories/user.repository.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { syncBidRoundForRfqStatus } from "@/modules/rfq/bid-round-analytics.mts";
import { assertRfqTransition } from "@/modules/shared/lib/rfq-transitions.mts";
import { prisma } from "@/lib/prisma.mts";
import { bidRankingService } from "@/modules/bid-ranking/service.mts";
import { negotiationRepository } from "./repository.mts";
import type {
  OpenNegotiationDtoType,
  SendNegotiationMessageDtoType,
  CloseNegotiationDtoType,
} from "./dto.mts";

class NegotiationService {
  async openNegotiation(
    rfqId: string,
    dto: OpenNegotiationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    assertBuyerCanWrite(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!["EVALUATION", "AWARD_RECOMMENDATION", "RE_EVALUATION"].includes(rfq.status)) {
      throw new AppError(
        "Negotiations can only be opened during evaluation phases",
        400,
      );
    }

    const isInvited = rfq.invitedVendors.some(
      (iv) => iv.vendorId === dto.vendorId,
    );
    if (!isInvited)
      throw new AppError("Vendor is not invited to this RFQ", 400);

    // v2: enforce negotiationMaxRounds cap
    if (rfq.isMultiRoundNegotiation && rfq.negotiationMaxRounds !== null) {
      const existingRoundCount =
        await negotiationRepository.countRoundsForVendor(rfqId, dto.vendorId);
      if (existingRoundCount >= (rfq.negotiationMaxRounds ?? Infinity)) {
        throw new AppError(
          `Maximum of ${rfq.negotiationMaxRounds} negotiation rounds allowed for this RFQ`,
          400,
        );
      }
    } else if (!rfq.isMultiRoundNegotiation) {
      const openThread = await negotiationRepository.findOpenByRfqAndVendor(
        rfqId,
        dto.vendorId,
      );
      if (openThread) {
        throw new AppError(
          "An open negotiation already exists for this vendor. Close it before starting another round.",
          400,
        );
      }
    }

    const roundCheck = await negotiationRepository.findByRfqAndVendor(
      rfqId,
      dto.vendorId,
      dto.roundNumber,
    );
    if (roundCheck)
      throw new AppError(
        "A negotiation thread already exists for this round",
        409,
      );

    const negotiation = await negotiationRepository.open({
      rfqId,
      vendorId: dto.vendorId,
      roundNumber: dto.roundNumber,
      openingMessage: dto.openingMessage,
      openingActorName: actor.name,
      openingActorId: actor.sub,
    });

    const full = await negotiationRepository.findById(negotiation.id);

    if (rfq.status !== "NEGOTIATION") {
      assertRfqTransition(rfq.status, "NEGOTIATION", "open negotiation");
      await prisma.rfq.update({
        where: { id: rfqId },
        data: { status: "NEGOTIATION" },
      });
      await syncBidRoundForRfqStatus(
        rfqId,
        rfq.currentBidRound ?? 1,
        "NEGOTIATION",
      );
    }

    activityFire(
      rfqId,
      `Negotiation opened (Round ${dto.roundNumber})`,
      actor.name,
    );
    auditFire({
      entityType: "Negotiation",
      entityId: negotiation.id,
      action: "Negotiation.Opened",
      performedByUserId: actor.sub,
      rfqId,
      vendorId: dto.vendorId,
      description: `Round ${dto.roundNumber} negotiation opened`,
      ipAddress: ip,
    });

    const vendorUserIds = await vendorMemberRepository.findUserIdsByVendorIds([
      dto.vendorId,
    ]);

    notifyFire(vendorUserIds, {
      title: "Negotiation Started",
      bodyText: `A buyer has opened a negotiation on ${rfq.rfqCode}`,
      actionUrl: `/vendor/negotiations?rfqId=${rfqId}`,
    });

    return full ?? negotiation;
  }

  async listAllForBuyer(actor: JWTPayload) {
    assertBuyer(actor);
    return negotiationRepository.findAllForBuyer();
  }

  async listAllForVendor(actor: JWTPayload) {
    assertVendor(actor);
    return negotiationRepository.findAllForVendor(actor.vendorId!);
  }

  async sendMessage(
    rfqId: string,
    negotiationId: string,
    dto: SendNegotiationMessageDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    const negotiation = await negotiationRepository.findById(negotiationId);
    if (!negotiation) throw new AppError("Negotiation not found", 404);
    if (negotiation.rfqId !== rfqId)
      throw new AppError("Negotiation not found", 404);
    if (negotiation.status !== "OPEN") {
      throw new AppError("This negotiation thread is closed", 400);
    }

    if (actor.actorType === "BUYER") {
      assertBuyer(actor);
    } else if (actor.actorType === "VENDOR") {
      assertVendor(actor);
      if (actor.vendorId !== negotiation.vendorId) {
        throw new AppError(
          "Forbidden: you are not part of this negotiation",
          403,
        );
      }
    } else {
      throw new AppError("Forbidden", 403);
    }

    const authorType = actor.actorType === "BUYER" ? "BUYER" : "VENDOR";
    const message = await negotiationRepository.sendMessage(negotiationId, {
      messageText: dto.messageText,
      attachmentUrl: dto.attachmentUrl ?? undefined,
      authorType,
      authorUserId: actor.sub,
    });

    auditFire({
      entityType: "NegotiationMessage",
      entityId: message.id,
      action: "NegotiationMessage.Sent",
      performedByUserId: actor.sub,
      rfqId,
      vendorId: negotiation.vendorId,
      description: `${authorType} sent message`,
      ipAddress: ip,
    });

    negotiationMessageRealtimeFire({
      rfqId,
      negotiationId,
      message: {
        id: message.id,
        messageText: message.messageText,
        authorType,
        authorUserId: actor.sub,
        createdAt: message.sentAt.toISOString(),
        attachmentUrl: message.attachmentUrl,
      },
    });

    if (authorType === "BUYER") {
      const vendorUserIds = await vendorMemberRepository.findUserIdsByVendorIds([
        negotiation.vendorId,
      ]);
      notifyFire(vendorUserIds, {
        title: "New negotiation message",
        bodyText: `The buyer sent a message on your negotiation thread`,
        actionUrl: `/vendor/negotiations?rfqId=${rfqId}`,
      });
    } else {
      const buyerUserIds = await userRepository.findProcurementBuyerUserIds();
      const rfq = await rfqRepository.findById(rfqId);
      notifyFire(buyerUserIds, {
        title: "New negotiation message",
        bodyText: `A vendor replied on negotiation for ${rfq?.rfqCode ?? "an RFQ"}`,
        actionUrl: `/buyer/bids/${rfqId}?tab=negotiations`,
      });
    }

    return message;
  }

  async listByRfq(rfqId: string, actor: JWTPayload) {
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);

    const threads = await negotiationRepository.findByRfq(rfqId);

    if (actor.actorType === "VENDOR") {
      assertVendor(actor);
      return threads.filter((thread) => thread.vendorId === actor.vendorId);
    }

    assertBuyer(actor);
    return threads;
  }

  async closeNegotiation(
    rfqId: string,
    negotiationId: string,
    dto: CloseNegotiationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    assertBuyerCanWrite(actor);
    const negotiation = await negotiationRepository.findById(negotiationId);
    if (!negotiation) throw new AppError("Negotiation not found", 404);
    if (negotiation.rfqId !== rfqId)
      throw new AppError("Negotiation not found", 404);
    if (negotiation.status !== "OPEN") {
      throw new AppError("Negotiation is already closed", 400);
    }

    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);

    const updated = await negotiationRepository.close(negotiationId, dto);

    if (dto.outcome === "ACCEPTED") {
      try {
        await bidRankingService.computeRankings(rfqId, actor);
      } catch {
        // Rankings may fail if quotes missing — negotiation close still succeeds
      }
    }

    const vendorUserIds = await vendorMemberRepository.findUserIdsByVendorIds([
      negotiation.vendorId,
    ]);
    const outcomeLabel =
      dto.outcome === "ACCEPTED"
        ? "accepted — rankings updated"
        : dto.outcome.toLowerCase();
    notifyFire(vendorUserIds, {
      title: `Negotiation ${dto.outcome.toLowerCase()}`,
      bodyText: `Your negotiation on ${rfq.rfqCode} was ${outcomeLabel}`,
      actionUrl: `/vendor/negotiations?rfqId=${rfqId}`,
    });

    activityFire(
      rfqId,
      `Negotiation ${dto.outcome.toLowerCase()} (Round ${negotiation.roundNumber})`,
      actor.name,
    );
    auditFire({
      entityType: "Negotiation",
      entityId: negotiationId,
      action: `Negotiation.${dto.outcome}`,
      performedByUserId: actor.sub,
      rfqId,
      vendorId: negotiation.vendorId,
      description: `Negotiation ${dto.outcome.toLowerCase()} by ${actor.name}`,
      ipAddress: ip,
    });

    const openCount = await negotiationRepository.countOpenByRfq(rfqId);
    if (openCount === 0 && rfq.status === "NEGOTIATION") {
      const nextStatus = rfq.rankingsApprovedAt
        ? "AWARD_RECOMMENDATION"
        : "EVALUATION";
      await prisma.rfq.update({
        where: { id: rfqId },
        data: { status: nextStatus },
      });
      await syncBidRoundForRfqStatus(
        rfqId,
        rfq.currentBidRound ?? 1,
        nextStatus,
      );
    }

    return updated;
  }
}

export const negotiationService = new NegotiationService();
