import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { assertBuyerCanWrite, assertVendor } from "@/modules/shared/lib/guards.mts";
import {
  auditFire,
  notifyFire,
  activityFire,
} from "@/modules/shared/lib/side-effects.mts";
import { clarificationRealtimeFire } from "@/modules/shared/lib/realtime-events.mts";
import { SOCKET_EVENTS } from "@/modules/realtime/types/events.mts";
import { userRepository } from "@/modules/shared/repositories/user.repository.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { vendorCanAccessRfq } from "@/modules/shared/lib/rfq-visibility.mts";
import { clarificationRepository } from "./repository.mts";
import type {
  AskClarificationDtoType,
  AnswerClarificationDtoType,
} from "./dto.mts";

class ClarificationService {
  async askClarification(
    rfqId: string,
    dto: AskClarificationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const vendorId = actor.vendorId!;

    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!rfq.allowClarifications) {
      throw new AppError(
        "This RFQ does not allow clarification questions",
        400,
      );
    }
    if (!["PUBLISHED", "OPEN"].includes(rfq.status)) {
      throw new AppError(
        "Clarifications can only be asked on PUBLISHED or OPEN RFQs",
        400,
      );
    }

    const isInvited = vendorCanAccessRfq(rfq, vendorId);
    if (!isInvited)
      throw new AppError("Forbidden: you are not invited to this RFQ", 403);

    const clarification = await clarificationRepository.ask(
      rfqId,
      vendorId,
      dto,
    );

    activityFire(rfqId, "Clarification question received", actor.name);
    auditFire({
      entityType: "Clarification",
      entityId: clarification.id,
      action: "Clarification.Asked",
      performedByUserId: actor.sub,
      rfqId,
      vendorId,
      ipAddress: ip,
    });

    // Notify buyer procurement staff
    const buyerUserIds = await userRepository.findProcurementBuyerUserIds();

    notifyFire(buyerUserIds, {
      title: "New Clarification Question",
      bodyText: `A vendor has asked a clarification question on ${rfq.rfqCode}`,
      actionUrl: `/buyer/bids/${rfqId}?tab=clarifications`,
    });

    clarificationRealtimeFire(SOCKET_EVENTS.CLARIFICATION_NEW, {
      rfqId,
      clarificationId: clarification.id,
      status: clarification.status,
      vendorId,
    });

    return clarification;
  }

  async answerClarification(
    rfqId: string,
    clarificationId: string,
    dto: AnswerClarificationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyerCanWrite(actor);
    const clarification =
      await clarificationRepository.findById(clarificationId);
    if (!clarification) throw new AppError("Clarification not found", 404);
    if (clarification.rfqId !== rfqId)
      throw new AppError("Clarification not found", 404);
    if (clarification.status === "ANSWERED") {
      throw new AppError("Clarification has already been answered", 400);
    }

    const answered = await clarificationRepository.answer(clarificationId, {
      answerText: dto.answerText,
      isVisibleToAllVendors: dto.isVisibleToAllVendors,
    });

    activityFire(rfqId, "Clarification answered", actor.name);
    auditFire({
      entityType: "Clarification",
      entityId: clarificationId,
      action: "Clarification.Answered",
      performedByUserId: actor.sub,
      rfqId,
      vendorId: clarification.vendorId,
      ipAddress: ip,
    });

    // Notify the asking vendor (and all vendors if isVisibleToAllVendors)
    const rfq = await rfqRepository.findById(rfqId);
    if (rfq) {
      const targetVendorIds = dto.isVisibleToAllVendors
        ? rfq.invitedVendors.map((iv) => iv.vendorId)
        : [clarification.vendorId];

      const vendorUserIds =
        await vendorMemberRepository.findUserIdsByVendorIds(targetVendorIds);

      notifyFire(vendorUserIds, {
        title: "Clarification Answered",
        bodyText: `A clarification question on ${rfq.rfqCode} has been answered`,
        actionUrl: `/vendor/bids/${rfqId}?tab=clarifications`,
      });

      clarificationRealtimeFire(SOCKET_EVENTS.CLARIFICATION_ANSWERED, {
        rfqId,
        clarificationId: clarificationId,
        status: answered.status,
        vendorId: clarification.vendorId,
      });
    }

    return answered;
  }
}

export const clarificationService = new ClarificationService();
