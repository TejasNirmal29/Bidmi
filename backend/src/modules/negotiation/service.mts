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
import { resolveNegotiationMaxRounds } from "@/modules/shared/lib/negotiation-rounds.mts";
import { negotiationRepository } from "./repository.mts";
import { assertUploaderOwnedFile } from "@/modules/upload/upload-access.mts";
import type {
  OpenNegotiationDtoType,
  SendNegotiationMessageDtoType,
  CloseNegotiationDtoType,
  ListNegotiationsQueryDtoType,
} from "./dto.mts";

class NegotiationService {
  private assertBiddingOpen(status: string) {
    if (status !== "OPEN") {
      throw new AppError(
        "Negotiations can only start or continue while bidding is open",
        400,
      );
    }
  }

  private assertNegotiationsAllowed(rfq: { allowNegotiations?: boolean | null }) {
    if (rfq.allowNegotiations === false) {
      throw new AppError("Negotiations are not enabled for this RFQ", 400);
    }
  }

  async openNegotiation(
    rfqId: string,
    dto: OpenNegotiationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    this.assertBiddingOpen(rfq.status);
    this.assertNegotiationsAllowed(rfq);

    let vendorId: string;
    let openingAuthorType: "BUYER" | "VENDOR";

    if (actor.actorType === "BUYER") {
      assertBuyer(actor);
      assertBuyerCanWrite(actor);
      if (!dto.vendorId) {
        throw new AppError("Select a vendor to open negotiation", 400);
      }
      vendorId = dto.vendorId;
      openingAuthorType = "BUYER";
    } else if (actor.actorType === "VENDOR") {
      assertVendor(actor);
      vendorId = actor.vendorId!;
      if (dto.vendorId && dto.vendorId !== vendorId) {
        throw new AppError("You can only open a negotiation for your company", 403);
      }
      openingAuthorType = "VENDOR";
    } else {
      throw new AppError("Forbidden", 403);
    }

    const isInvited = rfq.invitedVendors.some((iv) => iv.vendorId === vendorId);
    if (!isInvited) {
      throw new AppError("Vendor is not invited to this RFQ", 400);
    }

    const openThread = await negotiationRepository.findOpenByRfqAndVendor(
      rfqId,
      vendorId,
    );
    if (openThread) {
      throw new AppError(
        "Close the open thread before starting another.",
        400,
      );
    }

    const usedThreads =
      await negotiationRepository.countRoundsForVendor(rfqId, vendorId);
    const maxThreads = resolveNegotiationMaxRounds(rfq);

    if (usedThreads >= maxThreads) {
      throw new AppError(
        maxThreads === 1
          ? "This vendor already has a negotiation thread for this RFQ."
          : `Maximum of ${maxThreads} negotiation threads allowed for this vendor on this RFQ.`,
        400,
      );
    }

    const roundNumber = usedThreads + 1;

    const roundCheck = await negotiationRepository.findByRfqAndVendor(
      rfqId,
      vendorId,
      roundNumber,
    );
    if (roundCheck) {
      throw new AppError(
        "A negotiation thread already exists for this slot",
        409,
      );
    }

    if (!dto.openingMessage?.trim()) {
      throw new AppError("Enter a message to start the negotiation", 400);
    }

    const negotiation = await negotiationRepository.open({
      rfqId,
      vendorId,
      roundNumber,
      openingMessage: dto.openingMessage,
      openingActorName: actor.name,
      openingActorId: actor.sub,
      openingAuthorType,
    });

    const full = await negotiationRepository.findById(negotiation.id);

    activityFire(
      rfqId,
      maxThreads === 1
        ? "Negotiation opened"
        : `Negotiation opened (Thread ${roundNumber} of ${maxThreads})`,
      actor.name,
    );
    auditFire({
      entityType: "Negotiation",
      entityId: negotiation.id,
      action: "Negotiation.Opened",
      performedByUserId: actor.sub,
      rfqId,
      vendorId,
      description:
        maxThreads === 1
          ? "Private negotiation thread opened while bidding is open"
          : `Thread ${roundNumber} of ${maxThreads} opened while bidding is open`,
      ipAddress: ip,
    });

    if (openingAuthorType === "BUYER") {
      const vendorUserIds = await vendorMemberRepository.findUserIdsByVendorIds([
        vendorId,
      ]);
      notifyFire(vendorUserIds, {
        title: "Negotiation Started",
        bodyText: `The buyer opened a negotiation on ${rfq.rfqCode}`,
        actionUrl: `/vendor/bids/${rfqId}?tab=negotiations`,
      });
    } else {
      const buyerUserIds = await userRepository.findProcurementBuyerUserIds(
        rfq.organizationId,
      );
      notifyFire(buyerUserIds, {
        title: "Negotiation Started",
        bodyText: `A vendor opened a negotiation on ${rfq.rfqCode}`,
        actionUrl: `/buyer/bids/${rfqId}?tab=negotiations`,
      });
    }

    return full ?? negotiation;
  }

  async listAllForBuyer(
    actor: JWTPayload,
    query: ListNegotiationsQueryDtoType = { scope: "live" },
  ) {
    assertBuyer(actor);
    const scope = query.scope ?? "live";
    const [items, counts] = await Promise.all([
      negotiationRepository.findAllForBuyer(scope),
      negotiationRepository.countInboxForBuyer(),
    ]);
    return { items, counts, scope };
  }

  async listAllForVendor(
    actor: JWTPayload,
    query: ListNegotiationsQueryDtoType = { scope: "live" },
  ) {
    assertVendor(actor);
    const scope = query.scope ?? "live";
    const vendorId = actor.vendorId!;
    const [items, counts] = await Promise.all([
      negotiationRepository.findAllForVendor(vendorId, scope),
      negotiationRepository.countInboxForVendor(vendorId),
    ]);
    return { items, counts, scope };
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

    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    this.assertBiddingOpen(rfq.status);
    this.assertNegotiationsAllowed(rfq);

    if (actor.actorType === "BUYER") {
      assertBuyer(actor);
      assertBuyerCanWrite(actor);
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
    assertUploaderOwnedFile(dto.attachmentUrl, actor.sub);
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
        actionUrl: `/vendor/bids/${rfqId}?tab=negotiations`,
      });
    } else {
      const buyerUserIds = await userRepository.findProcurementBuyerUserIds(
        rfq.organizationId,
      );
      notifyFire(buyerUserIds, {
        title: "New negotiation message",
        bodyText: `A vendor replied on negotiation for ${rfq.rfqCode}`,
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

    const vendorUserIds = await vendorMemberRepository.findUserIdsByVendorIds([
      negotiation.vendorId,
    ]);
    notifyFire(vendorUserIds, {
      title: `Negotiation ${dto.outcome.toLowerCase()}`,
      bodyText: `Your negotiation on ${rfq.rfqCode} was ${dto.outcome.toLowerCase()}`,
      actionUrl: `/vendor/bids/${rfqId}?tab=negotiations`,
    });

    activityFire(
      rfqId,
      negotiation.roundNumber > 1
        ? `Negotiation ${dto.outcome.toLowerCase()} (Thread ${negotiation.roundNumber})`
        : `Negotiation ${dto.outcome.toLowerCase()}`,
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

    return updated;
  }
}

export const negotiationService = new NegotiationService();
