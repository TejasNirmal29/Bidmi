import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import {
  assertBuyerCanWrite,
  assertVendor,
} from "@/modules/shared/lib/guards.mts";
import {
  auditFire,
  notifyFire,
  activityFire,
} from "@/modules/shared/lib/side-effects.mts";
import { scaleQuoteToTargetGrand } from "@/modules/shared/lib/quotation-math.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { userRepository } from "@/modules/shared/repositories/user.repository.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { rfqRealtimeFire } from "@/modules/shared/lib/realtime-events.mts";
import { SOCKET_EVENTS } from "@/modules/realtime/types/events.mts";
import { quotationRepository } from "@/modules/quotation/repository.mts";
import { bidRankingService } from "@/modules/bid-ranking/service.mts";
import { priceRevisionRepository } from "./repository.mts";
import type { RequestPriceRevisionDtoType } from "./dto.mts";

class PriceRevisionService {
  async requestRevision(
    rfqId: string,
    dto: RequestPriceRevisionDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyerCanWrite(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "OPEN") {
      throw new AppError(
        "A price can only be offered while bidding is open",
        400,
      );
    }

    const isInvited = rfq.invitedVendors.some(
      (iv) => iv.vendorId === dto.vendorId,
    );
    if (!isInvited) {
      throw new AppError("Vendor is not invited to this RFQ", 400);
    }

    const quote = await quotationRepository.findByRfqAndVendor(
      rfqId,
      dto.vendorId,
    );
    if (!quote || !["SUBMITTED", "REVISED"].includes(quote.status)) {
      throw new AppError(
        "Offer a price only after the vendor has submitted a quotation",
        400,
      );
    }

    const existingPending = await priceRevisionRepository.findPendingForVendor(
      rfqId,
      dto.vendorId,
    );
    if (existingPending) {
      throw new AppError(
        "A pending price offer already exists for this vendor",
        409,
      );
    }

    const revision = await priceRevisionRepository.create({
      rfqId,
      vendorId: dto.vendorId,
      requestedById: actor.sub,
      offeredAmount: dto.offeredAmount,
      reasonText: dto.reasonText,
      respondBy: dto.respondBy,
      internalNote: dto.internalNote,
    });

    activityFire(rfqId, "Buyer offered a price", actor.name);
    auditFire({
      entityType: "PriceRevision",
      entityId: revision.id,
      action: "PriceRevision.Offered",
      performedByUserId: actor.sub,
      rfqId,
      vendorId: dto.vendorId,
      changePayload: { offeredAmount: dto.offeredAmount },
      ipAddress: ip,
    });

    const vendorUserIds = await vendorMemberRepository.findUserIdsByVendorIds([
      dto.vendorId,
    ]);
    notifyFire(vendorUserIds, {
      title: "Buyer offered a price",
      bodyText: `The buyer offered ₹${dto.offeredAmount} on ${rfq.rfqCode}. Accept or decline from your bid.`,
      actionUrl: `/vendor/bids/${rfqId}?tab=quotation`,
    });

    rfqRealtimeFire(SOCKET_EVENTS.RFQ_UPDATED, {
      rfqId,
      rfqCode: rfq.rfqCode,
      status: rfq.status,
      updatedAt: new Date().toISOString(),
    });

    return revision;
  }

  async acceptOffer(
    rfqId: string,
    revisionId: string,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const vendorId = actor.vendorId!;
    const revision = await priceRevisionRepository.findById(revisionId);
    if (!revision || revision.rfqId !== rfqId) {
      throw new AppError("Price offer not found", 404);
    }
    if (revision.vendorId !== vendorId) {
      throw new AppError("Forbidden", 403);
    }
    if (revision.status !== "PENDING") {
      throw new AppError("This price offer is no longer pending", 400);
    }

    const offeredAmount = Number(revision.offeredAmount);
    if (!Number.isFinite(offeredAmount) || offeredAmount <= 0) {
      throw new AppError("This offer has no amount to accept", 400);
    }

    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "OPEN") {
      throw new AppError("Offers can only be accepted while bidding is open", 400);
    }

    const quote = await quotationRepository.findByRfqAndVendor(
      rfqId,
      vendorId,
    );
    if (!quote || !["SUBMITTED", "REVISED", "DRAFT"].includes(quote.status)) {
      throw new AppError("No quotation found to accept this offer against", 400);
    }
    if (!quote.lines?.length) {
      throw new AppError("Quotation has no priced lines to scale", 400);
    }

    const scaled = scaleQuoteToTargetGrand(
      quote.lines.map((line) => ({
        rfqLineItemId: line.rfqLineItemId,
        quantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
        gstPercent: line.gstPercent != null ? Number(line.gstPercent) : undefined,
        discountPercent:
          line.discountPercent != null ? Number(line.discountPercent) : undefined,
        freightAmount:
          line.freightAmount != null ? Number(line.freightAmount) : undefined,
        warrantyMonths: line.warrantyMonths ?? undefined,
        brandOffered: line.brandOffered ?? undefined,
        lineRemarks: line.lineRemarks ?? undefined,
      })),
      offeredAmount,
    );

    const revised = await quotationRepository.revise(
      quote.id,
      quote.version,
      {
        lines: scaled.linesWithTotals,
        asDraft: false,
        currentStatus: quote.status,
        computedTotals: {
          subtotal: scaled.subtotal,
          totalGst: scaled.totalGst,
          grand: scaled.grand,
        },
      },
    );

    await priceRevisionRepository.markCompleted(revision.id);
    await bidRankingService.refreshLiveRanks(rfqId, actor);

    activityFire(rfqId, `${actor.name} accepted the offered price`, actor.name);
    auditFire({
      entityType: "PriceRevision",
      entityId: revision.id,
      action: "PriceRevision.Accepted",
      performedByUserId: actor.sub,
      rfqId,
      vendorId,
      changePayload: { offeredAmount, grandTotal: scaled.grand },
      ipAddress: ip,
    });

    const buyerUserIds = await userRepository.findProcurementBuyerUserIds(
      rfq.organizationId,
    );
    notifyFire(buyerUserIds, {
      title: "Vendor accepted price offer",
      bodyText: `${actor.name} accepted ₹${offeredAmount} on ${rfq.rfqCode}`,
      actionUrl: `/buyer/bids/${rfqId}?tab=evaluation`,
    });

    return revised;
  }

  async declineOffer(
    rfqId: string,
    revisionId: string,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const vendorId = actor.vendorId!;
    const revision = await priceRevisionRepository.findById(revisionId);
    if (!revision || revision.rfqId !== rfqId) {
      throw new AppError("Price offer not found", 404);
    }
    if (revision.vendorId !== vendorId) {
      throw new AppError("Forbidden", 403);
    }
    if (revision.status !== "PENDING") {
      throw new AppError("This price offer is no longer pending", 400);
    }

    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "OPEN") {
      throw new AppError("Offers can only be declined while bidding is open", 400);
    }

    const updated = await priceRevisionRepository.markDeclined(revisionId);
    const offeredAmount = Number(revision.offeredAmount);

    activityFire(
      rfqId,
      `${actor.name} declined the offered price`,
      actor.name,
    );
    auditFire({
      entityType: "PriceRevision",
      entityId: revision.id,
      action: "PriceRevision.Declined",
      performedByUserId: actor.sub,
      rfqId,
      vendorId,
      changePayload: Number.isFinite(offeredAmount)
        ? { offeredAmount }
        : undefined,
      ipAddress: ip,
    });

    const buyerUserIds = await userRepository.findProcurementBuyerUserIds(
      rfq.organizationId,
    );
    notifyFire(buyerUserIds, {
      title: "Vendor declined price offer",
      bodyText: Number.isFinite(offeredAmount)
        ? `${actor.name} declined ₹${offeredAmount} on ${rfq.rfqCode}`
        : `${actor.name} declined the price offer on ${rfq.rfqCode}`,
      actionUrl: `/buyer/bids/${rfqId}?tab=evaluation`,
    });

    rfqRealtimeFire(SOCKET_EVENTS.RFQ_UPDATED, {
      rfqId,
      rfqCode: rfq.rfqCode,
      status: rfq.status,
      updatedAt: new Date().toISOString(),
    });

    return updated;
  }
}

export const priceRevisionService = new PriceRevisionService();
