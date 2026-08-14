import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import {
  assertBuyer,
  assertBuyerCanAward,
  assertVendor,
} from "@/modules/shared/lib/guards.mts";
import {
  auditFire,
  notifyFire,
  activityFire,
} from "@/modules/shared/lib/side-effects.mts";
import { generatePoCode } from "@/modules/shared/lib/code-generators.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { userRepository } from "@/modules/shared/repositories/user.repository.mts";
import { prisma } from "@/lib/prisma.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { syncBidRoundForRfqStatus } from "@/modules/rfq/bid-round-analytics.mts";
import { assertRfqTransition } from "@/modules/shared/lib/rfq-transitions.mts";
import { quotationRepository } from "@/modules/quotation/repository.mts";
import { purchaseOrderRepository } from "./repository.mts";
import type {
  GeneratePurchaseOrderDtoType,
  AcknowledgePurchaseOrderDtoType,
  MarkDeliveredDtoType,
  AddPoDocumentDtoType,
} from "./dto.mts";

class PurchaseOrderService {
  async generatePurchaseOrder(
    rfqId: string,
    dto: GeneratePurchaseOrderDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyerCanAward(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!["AWARDED", "CONTRACTING"].includes(rfq.status)) {
      throw new AppError(
        `Purchase orders can only be generated after award (current status: ${rfq.status}). Award the vendor first, then create and send the PO.`,
        400,
      );
    }
    if (!rfq.awardedVendorId)
      throw new AppError("RFQ has no awarded vendor", 400);

    const existingPos = await purchaseOrderRepository.findByRfq(rfqId);
    const activePos = existingPos.filter((po) => po.status !== "CANCELLED");
    if (activePos.length > 0) {
      throw new AppError(
        "A purchase order already exists for this RFQ. Send or cancel the existing PO before generating another.",
        409,
      );
    }

    // Build PO line items from the awarded vendor's submitted quotation
    const awardedQuotation = rfq.quotations.find(
      (q) =>
        q.vendorId === rfq.awardedVendorId &&
        (q.status === "SUBMITTED" || q.status === "REVISED"),
    );
    if (!awardedQuotation) {
      throw new AppError(
        "Could not find submitted quotation for awarded vendor",
        400,
      );
    }

    // Fetch full quotation details for line items
    const fullQuotation = await quotationRepository.findById(
      awardedQuotation.id,
    );
    if (!fullQuotation) throw new AppError("Quotation data not found", 400);

    const poCode = await generatePoCode();

    const lineItems = fullQuotation.lines.map((l) => ({
      rfqLineItemId: l.rfqLineItemId,
      itemName: l.rfqLineItem.name,
      quantity: Number(l.quantity),
      uom: l.rfqLineItem.uom,
      unitPrice: Number(l.unitPrice),
      gstPercent: Number(l.gstPercent),
      lineTotal: Number(l.lineTotal),
      warrantyMonths: l.warrantyMonths ?? undefined,
    }));

    const subtotalAmount = Number(fullQuotation.subtotalAmount);
    const totalGstAmount = Number(fullQuotation.totalGstAmount);
    const netPayableAmount = Number(fullQuotation.grandTotal);

    if (rfq.status !== "CONTRACTING") {
      assertRfqTransition(rfq.status, "CONTRACTING", "generate purchase order");
    }

    const poPayload = {
      poCode,
      rfqId,
      vendorId: rfq.awardedVendorId,
      subtotalAmount,
      totalGstAmount,
      netPayableAmount,
      paymentTerms: dto.paymentTerms ?? fullQuotation.paymentTerms ?? undefined,
      deliveryTerms: dto.deliveryTerms,
      internalNotes: dto.internalNotes,
      expectedDeliveryDate: dto.expectedDeliveryDate,
      lineItems,
    };

    const po = await prisma.$transaction(async (tx) => {
      const created = await purchaseOrderRepository.create(poPayload, tx);
      if (rfq.status !== "CONTRACTING") {
        await tx.rfq.update({
          where: { id: rfqId },
          data: { status: "CONTRACTING" },
        });
      }
      return created;
    });

    if (rfq.status !== "CONTRACTING") {
      await syncBidRoundForRfqStatus(
        rfqId,
        rfq.currentBidRound ?? 1,
        "CONTRACTING",
        { awardedVendorId: rfq.awardedVendorId ?? undefined },
      );
    }

    activityFire(rfqId, `Purchase Order ${poCode} generated`, actor.name);
    auditFire({
      entityType: "PurchaseOrder",
      entityId: po.id,
      action: "PurchaseOrder.Generated",
      performedByUserId: actor.sub,
      rfqId,
      vendorId: rfq.awardedVendorId,
      description: `${poCode} generated — ₹${netPayableAmount}`,
      ipAddress: ip,
    });

    return po;
  }

  async getPurchaseOrder(id: string, actor: JWTPayload) {
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    if (actor.actorType === "VENDOR") {
      if (po.vendorId !== actor.vendorId || po.status === "DRAFT") {
        throw new AppError("Forbidden", 403);
      }
    }
    return po;
  }

  async issuePurchaseOrder(id: string, actor: JWTPayload, ip?: string) {
    assertBuyerCanAward(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    if (po.status !== "DRAFT")
      throw new AppError("Only DRAFT purchase orders can be issued", 400);

    const updated = await purchaseOrderRepository.issue(id);

    auditFire({
      entityType: "PurchaseOrder",
      entityId: id,
      action: "PurchaseOrder.Issued",
      performedByUserId: actor.sub,
      rfqId: po.rfqId,
      vendorId: po.vendorId,
      ipAddress: ip,
    });

    const vendorUserIds = await vendorMemberRepository.findUserIdsByVendorIds([
      po.vendorId,
    ]);

    notifyFire(vendorUserIds, {
      title: "Purchase Order Issued",
      bodyText: `Purchase order ${po.poCode} has been issued to you`,
      actionUrl: `/vendor/purchase-orders/${id}`,
    });

    return updated;
  }

  async cancelPurchaseOrder(id: string, actor: JWTPayload, ip?: string) {
    assertBuyerCanAward(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    if (!["DRAFT", "ISSUED"].includes(po.status)) {
      throw new AppError(
        "Only DRAFT or ISSUED purchase orders can be cancelled",
        400,
      );
    }

    const updated = await purchaseOrderRepository.cancel(id);

    auditFire({
      entityType: "PurchaseOrder",
      entityId: id,
      action: "PurchaseOrder.Cancelled",
      performedByUserId: actor.sub,
      rfqId: po.rfqId,
      vendorId: po.vendorId,
      ipAddress: ip,
    });

    if (po.status === "ISSUED") {
      const vendorUserIds = await vendorMemberRepository.findUserIdsByVendorIds([
        po.vendorId,
      ]);
      notifyFire(vendorUserIds, {
        title: "Purchase Order Cancelled",
        bodyText: `Purchase order ${po.poCode} has been cancelled`,
        actionUrl: `/vendor/purchase-orders/${id}`,
      });
    }

    return updated;
  }

  async acknowledgePurchaseOrder(
    id: string,
    dto: AcknowledgePurchaseOrderDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    if (po.vendorId !== actor.vendorId) throw new AppError("Forbidden", 403);
    if (po.status !== "ISSUED") {
      throw new AppError(
        "Only ISSUED purchase orders can be acknowledged",
        400,
      );
    }

    const updated = await purchaseOrderRepository.acknowledge(id);

    const buyerUserIds = await userRepository.findProcurementBuyerUserIds();
    notifyFire(buyerUserIds, {
      title: "Purchase order acknowledged",
      bodyText: `Vendor acknowledged purchase order ${po.poCode}`,
      actionUrl: `/buyer/bids/${po.rfqId}?tab=purchaseOrders`,
    });

    auditFire({
      entityType: "PurchaseOrder",
      entityId: id,
      action: "PurchaseOrder.Acknowledged",
      performedByUserId: actor.sub,
      rfqId: po.rfqId,
      vendorId: po.vendorId,
      description: dto.note,
      ipAddress: ip,
    });

    return updated;
  }

  async markDelivered(
    id: string,
    dto: MarkDeliveredDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    if (po.status !== "ACKNOWLEDGED") {
      throw new AppError(
        "Only ACKNOWLEDGED purchase orders can be marked as delivered",
        400,
      );
    }

    const updated = await purchaseOrderRepository.markDelivered(id);

    auditFire({
      entityType: "PurchaseOrder",
      entityId: id,
      action: "PurchaseOrder.Delivered",
      performedByUserId: actor.sub,
      rfqId: po.rfqId,
      vendorId: po.vendorId,
      description: dto.note,
      ipAddress: ip,
    });

    return updated;
  }

  async addDocument(id: string, dto: AddPoDocumentDtoType, actor: JWTPayload) {
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);

    if (actor.actorType === "VENDOR" && po.vendorId !== actor.vendorId) {
      throw new AppError("Forbidden", 403);
    }
    if (actor.actorType === "BUYER") assertBuyer(actor);

    return purchaseOrderRepository.addDocument(id, {
      ...dto,
      uploadedByUserId: actor.sub,
    });
  }

  async listMyPurchaseOrders(actor: JWTPayload) {
    assertVendor(actor);
    return purchaseOrderRepository.findByVendor(actor.vendorId!);
  }
}

export const purchaseOrderService = new PurchaseOrderService();
