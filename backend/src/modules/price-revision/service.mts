import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { assertBuyer } from "@/modules/shared/lib/guards.mts";
import {
  auditFire,
  notifyFire,
  activityFire,
} from "@/modules/shared/lib/side-effects.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { priceRevisionRepository } from "./repository.mts";
import type { RequestPriceRevisionDtoType } from "./dto.mts";

class PriceRevisionService {
  async requestRevision(
    rfqId: string,
    dto: RequestPriceRevisionDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "EVALUATION") {
      throw new AppError(
        "Price revisions can only be requested during EVALUATION",
        400,
      );
    }

    const isInvited = rfq.invitedVendors.some(
      (iv) => iv.vendorId === dto.vendorId,
    );
    if (!isInvited)
      throw new AppError("Vendor is not invited to this RFQ", 400);

    const existingPending = await priceRevisionRepository.findPendingForVendor(
      rfqId,
      dto.vendorId,
    );
    if (existingPending)
      throw new AppError(
        "A pending price revision already exists for this vendor",
        409,
      );

    const revision = await priceRevisionRepository.create({
      rfqId,
      vendorId: dto.vendorId,
      requestedById: actor.sub,
      reasonText: dto.reasonText,
      respondBy: dto.respondBy,
      internalNote: dto.internalNote,
    });

    activityFire(rfqId, "Price revision requested", actor.name);
    auditFire({
      entityType: "PriceRevision",
      entityId: revision.id,
      action: "PriceRevision.Requested",
      performedByUserId: actor.sub,
      rfqId,
      vendorId: dto.vendorId,
      ipAddress: ip,
    });

    const vendorUserIds = await vendorMemberRepository.findUserIdsByVendorIds([
      dto.vendorId,
    ]);

    notifyFire(vendorUserIds, {
      title: "Price Revision Requested",
      bodyText: `The buyer has requested a revised price for ${rfq.rfqCode}`,
      actionUrl: `/vendor/bids/${rfqId}?tab=quotation`,
    });

    return revision;
  }
}

export const priceRevisionService = new PriceRevisionService();
