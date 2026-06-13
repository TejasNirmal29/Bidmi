// src/modules/bid/service.ts
// ─────────────────────────────────────────────────────────────────────────────
// Business-logic layer.  Zero HTTP, zero Prisma client usage — delegates all
// data access to the repository layer.
//
// Patterns:
//   • AppError thrown for all guard failures
//   • All side-effects (audit, notifications, activity feed) are fire-and-forget
//     via void + .catch() — they never block the response
//   • Transactions are pushed down into the repository where possible
//   • No soft-delete; every delete is permanent
//   • Role-based access guards are expressed as early-return throws
// ─────────────────────────────────────────────────────────────────────────────

import { AppError } from "@/middlewares/error.middleware.mts";
import { prisma } from "@/lib/prisma.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import {
  rfqRepository,
  quotationRepository,
  negotiationRepository,
  clarificationRepository,
  priceRevisionRepository,
  bidRankingRepository,
  purchaseOrderRepository,
  auditLogRepository,
  notificationRepository,
  vendorRepository,
  platformConfigRepository,
} from "./repository.mts";
import type {
  CreateRfqDtoType,
  UpdateRfqDtoType,
  RfqListQueryDtoType,
  PublishRfqDtoType,
  ReopenBiddingDtoType,
  AwardRfqDtoType,
  CancelRfqDtoType,
  InviteVendorDtoType,
  AddRfqAttachmentDtoType,
  UpsertRfqLineItemsDtoType,
  SubmitQuotationDtoType,
  WithdrawQuotationDtoType,
  AddQuotationDocumentDtoType,
  OpenNegotiationDtoType,
  SendNegotiationMessageDtoType,
  CloseNegotiationDtoType,
  AskClarificationDtoType,
  AnswerClarificationDtoType,
  RequestPriceRevisionDtoType,
  SaveBidRankingsDtoType,
  GeneratePurchaseOrderDtoType,
  AcknowledgePurchaseOrderDtoType,
  MarkDeliveredDtoType,
  AddPoDocumentDtoType,
  VendorInvitationsQueryDtoType,
  VendorQuotationsQueryDtoType,
  VendorListQueryDtoType,
  AuditLogQueryDtoType,
} from "./dto.mts";

// ─────────────────────────────────────────────────────────────────────────────
// Code generators
// ─────────────────────────────────────────────────────────────────────────────

async function generateRfqCode(): Promise<string> {
  const cfg = await platformConfigRepository.get();
  const prefix = cfg?.rfqCodePrefix ?? "RFQ";
  const year = new Date().getFullYear();
  const count = await prisma.rfq.count();
  return `${prefix}-${year}-${String(count + 1).padStart(4, "0")}`;
}

async function generateQuotationCode(): Promise<string> {
  const count = await prisma.quotation.count();
  const year = new Date().getFullYear();
  return `QUO-${year}-${String(count + 1).padStart(4, "0")}`;
}

async function generatePoCode(): Promise<string> {
  const cfg = await platformConfigRepository.get();
  const prefix = cfg?.poCodePrefix ?? "PO";
  const year = new Date().getFullYear();
  const count = await prisma.purchaseOrder.count();
  return `${prefix}-${year}-${String(count + 1).padStart(4, "0")}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Line-total calculation
// ─────────────────────────────────────────────────────────────────────────────

function computeLineTotals(
  lines: Array<{
    rfqLineItemId: string;
    unitPrice: number;
    gstPercent?: number;
    discountPercent?: number;
    freightAmount?: number;
    deliveryDays?: number;
    lineRemarks?: string;
    quantity: number;
  }>,
): {
  linesWithTotals: Array<(typeof lines)[0] & { lineTotal: number }>;
  subtotal: number;
  totalGst: number;
  grand: number;
} {
  let subtotal = 0;
  let totalGst = 0;

  const linesWithTotals = lines.map((l) => {
    const gstPct = l.gstPercent ?? 18;
    const discountPct = l.discountPercent ?? 0;
    const freight = l.freightAmount ?? 0;
    const baseAmount = l.unitPrice * l.quantity * (1 - discountPct / 100);
    const gstAmount = baseAmount * (gstPct / 100);
    const lineTotal = Math.round(baseAmount + gstAmount + freight);
    subtotal += baseAmount;
    totalGst += gstAmount;
    return { ...l, lineTotal };
  });

  return {
    linesWithTotals,
    subtotal: Math.round(subtotal),
    totalGst: Math.round(totalGst),
    grand: Math.round(subtotal + totalGst),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Access guards
// ─────────────────────────────────────────────────────────────────────────────

function assertBuyer(actor: JWTPayload): void {
  if (actor.actorType !== "BUYER")
    // was: actor.role
    throw new AppError("Forbidden: buyer access required", 403);
}
function assertAdmin(actor: JWTPayload): void {
  if (actor.role !== "BUYER" || actor.buyerPermission !== "PROCUREMENT_ADMIN") {
    throw new AppError("Forbidden: admin access required", 403);
  }
}

function assertBuyerCanAward(actor: JWTPayload): void {
  if (
    actor.role !== "BUYER" ||
    (actor.buyerPermission !== "PROCUREMENT_ADMIN" &&
      actor.buyerPermission !== "PROCUREMENT_STAFF")
  ) {
    throw new AppError("Forbidden: insufficient permission to award", 403);
  }
}

function assertVendor(actor: JWTPayload): void {
  if (actor.actorType !== "VENDOR" || !actor.vendorId)
    throw new AppError("Forbidden: vendor access required", 403);
}

// ─────────────────────────────────────────────────────────────────────────────
// Fire-and-forget side effects
// ─────────────────────────────────────────────────────────────────────────────

function auditFire(
  data: Parameters<typeof auditLogRepository.create>[0],
): void {
  void auditLogRepository
    .create(data)
    .catch((err) => console.error("[audit] failed:", err));
}

function notifyFire(
  userIds: string[],
  data: Parameters<typeof notificationRepository.notifyUsers>[1],
): void {
  void notificationRepository
    .notifyUsers(userIds, data)
    .catch((err) => console.error("[notify] failed:", err));
}

function activityFire(
  rfqId: string,
  eventLabel: string,
  actorName?: string,
  eventDetail?: string,
): void {
  void rfqRepository
    .addActivityEvent({ rfqId, eventLabel, actorName, eventDetail })
    .catch((err) => console.error("[activity] failed:", err));
}

// ─────────────────────────────────────────────────────────────────────────────
// RFQ SERVICE
// ─────────────────────────────────────────────────────────────────────────────

class RfqService {
  async listRfqs(query: RfqListQueryDtoType, actor: JWTPayload) {
    assertBuyer(actor);
    const scopedQuery =
      actor.buyerPermission === "VIEWER" ||
      actor.buyerPermission === "PROCUREMENT_STAFF" ||
      actor.buyerPermission === "PROCUREMENT_ADMIN"
        ? query
        : { ...query, createdById: actor.sub };
    return rfqRepository.findAll(scopedQuery);
  }

  async getRfq(id: string, actor: JWTPayload) {
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);

    if (actor.role === "VENDOR") {
      const isInvited = rfq.invitedVendors.some(
        (iv) => iv.vendorId === actor.vendorId,
      );
      if (!isInvited) throw new AppError("RFQ not found", 404);
      if (actor.vendorId) {
        void rfqRepository
          .markInvitationViewed(id, actor.vendorId)
          .catch(() => {});
      }
      if (rfq.isBlindBidding) {
        return {
          ...rfq,
          quotations: rfq.quotations.filter(
            (q) => q.vendorId === actor.vendorId,
          ),
          bidRankings: [],
        };
      }
    }

    return rfq;
  }

  async createRfq(dto: CreateRfqDtoType, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    if (actor.buyerPermission === "VIEWER") {
      throw new AppError("Forbidden: viewers cannot create RFQs", 403);
    }

    const vendorChecks = await Promise.all(
      dto.invitedVendorIds.map((id) => vendorRepository.findActiveById(id)),
    );
    const badVendor = vendorChecks.findIndex((v) => !v);
    if (badVendor !== -1) {
      throw new AppError(
        `Vendor ${dto.invitedVendorIds[badVendor]} not found or not active`,
        400,
      );
    }

    const rfqCode = await generateRfqCode();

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
      isBlindBidding: dto.isBlindBidding,
      isMultiRoundNegotiation: dto.isMultiRoundNegotiation,
      requireTechnicalBid: dto.requireTechnicalBid,
      invitedVendorIds: dto.invitedVendorIds,
      lineItems: dto.lineItems,
      timerDurationValue: dto.timerDurationValue,
      timerDurationUnit: dto.timerDurationUnit,
      createdById: actor.sub,
      createdBy: { name: actor.name },
    } as any);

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
    if (rfq.status !== "DRAFT") {
      throw new AppError("Only DRAFT RFQs can be edited", 400);
    }
    if (
      actor.buyerPermission === "PROCUREMENT_STAFF" &&
      rfq.createdById !== actor.sub
    ) {
      throw new AppError("Forbidden: you can only edit your own RFQs", 403);
    }

    const updated = await rfqRepository.update(id, dto);

    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: "Rfq.Updated",
      performedByUserId: actor.sub,
      rfqId: id,
      description: `${rfq.rfqCode} updated by ${actor.name}`,
      changePayload: dto,
      ipAddress: ip,
    });

    return updated;
  }

  async publishRfq(
    _dto: PublishRfqDtoType,
    id: string,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "DRAFT") {
      throw new AppError("Only DRAFT RFQs can be published", 400);
    }
    if (!rfq.lineItems.length) {
      throw new AppError("Add at least one line item before publishing", 400);
    }
    if (!rfq.invitedVendors.length) {
      throw new AppError("Invite at least one vendor before publishing", 400);
    }

    const published = await rfqRepository.publish(id);

    activityFire(
      id,
      "RFQ Published",
      actor.name,
      `${rfq.invitedVendors.length} vendors notified`,
    );
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: "Rfq.Published",
      performedByUserId: actor.sub,
      rfqId: id,
      description: `${rfq.rfqCode} published. ${rfq.invitedVendors.length} vendors invited.`,
      ipAddress: ip,
    });

    const vendorUserIds = await prisma.vendorMember
      .findMany({
        where: {
          vendorId: { in: rfq.invitedVendors.map((v) => v.vendorId) },
        },
        select: { userId: true },
      })
      .then((rows) => rows.map((r) => r.userId));

    notifyFire(vendorUserIds, {
      title: "New RFQ Invitation",
      bodyText: `You have been invited to bid on ${rfq.rfqCode}: ${rfq.title}`,
      actionUrl: `/vendor/rfqs/${id}`,
    });

    return published;
  }

  async openBidding(id: string, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "PUBLISHED") {
      throw new AppError("Only PUBLISHED RFQs can be opened for bidding", 400);
    }

    const opened = await rfqRepository.open(id);

    activityFire(id, "Bidding Opened", actor.name);
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: "Rfq.Opened",
      performedByUserId: actor.sub,
      rfqId: id,
      description: `${rfq.rfqCode} bidding opened`,
      ipAddress: ip,
    });

    return opened;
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
    if (!["EVALUATION", "CLOSED", "OPEN"].includes(rfq.status)) {
      throw new AppError(
        "Bidding can only be reopened from EVALUATION or CLOSED status",
        400,
      );
    }

    await rfqRepository.reopenTimer(id, dto);

    activityFire(
      id,
      "Bidding Reopened",
      actor.name,
      `Extended by ${dto.durationValue} ${dto.durationUnit}`,
    );
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: "Rfq.Reopened",
      performedByUserId: actor.sub,
      rfqId: id,
      description: `Bidding reopened for ${dto.durationValue} ${dto.durationUnit} by ${actor.name}`,
      ipAddress: ip,
    });

    return rfqRepository.findById(id);
  }

  async moveToEvaluation(id: string, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "OPEN") {
      throw new AppError("Only OPEN RFQs can be moved to evaluation", 400);
    }

    await rfqRepository.closeTimer(id);
    const updated = await rfqRepository.moveToEvaluation(id);

    activityFire(
      id,
      "Moved to Evaluation",
      actor.name,
      "Bid evaluation in progress",
    );
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: "Rfq.MovedToEvaluation",
      performedByUserId: actor.sub,
      rfqId: id,
      description: `${rfq.rfqCode} moved to evaluation by ${actor.name}`,
      ipAddress: ip,
    });

    return updated;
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
    if (rfq.status !== "EVALUATION") {
      throw new AppError("Only RFQs in EVALUATION status can be awarded", 400);
    }

    const isInvited = rfq.invitedVendors.some(
      (iv) => iv.vendorId === dto.vendorId,
    );
    if (!isInvited) {
      throw new AppError("The selected vendor is not invited to this RFQ", 400);
    }

    const winnerQuote = rfq.quotations.find(
      (q) =>
        q.vendorId === dto.vendorId &&
        (q.status === "SUBMITTED" || q.status === "REVISED"),
    );
    if (!winnerQuote) {
      throw new AppError(
        "The selected vendor has not submitted a quotation",
        400,
      );
    }

    const awarded = await rfqRepository.award(id, {
      vendorId: dto.vendorId,
      awardNotes: dto.awardNotes,
    });

    const vendorName =
      rfq.invitedVendors.find((iv) => iv.vendorId === dto.vendorId)?.vendor
        .tradingName ?? "Vendor";
    activityFire(id, `Awarded to ${vendorName}`, actor.name, dto.awardNotes);
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: "Rfq.Awarded",
      performedByUserId: actor.sub,
      rfqId: id,
      vendorId: dto.vendorId,
      description: `${rfq.rfqCode} awarded to ${vendorName}`,
      ipAddress: ip,
    });

    const awardedUserIds = await prisma.vendorMember
      .findMany({
        where: { vendorId: dto.vendorId },
        select: { userId: true },
      })
      .then((r) => r.map((m) => m.userId));

    notifyFire(awardedUserIds, {
      title: "🎉 Contract Awarded",
      bodyText: `You have been awarded the contract for ${rfq.rfqCode}: ${rfq.title}`,
      actionUrl: `/vendor/rfqs/${id}`,
    });

    return awarded;
  }

  async cancelRfq(
    id: string,
    _dto: CancelRfqDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertAdmin(actor);
    const rfq = await rfqRepository.findById(id);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status === "CLOSED" || rfq.status === "CANCELLED") {
      throw new AppError("RFQ is already closed or cancelled", 400);
    }

    const cancelled = await rfqRepository.cancel(id);

    activityFire(id, "RFQ Cancelled", actor.name);
    auditFire({
      entityType: "Rfq",
      entityId: id,
      action: "Rfq.Cancelled",
      performedByUserId: actor.sub,
      rfqId: id,
      description: `${rfq.rfqCode} cancelled by ${actor.name}`,
      ipAddress: ip,
    });

    return cancelled;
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
    return rfqRepository.addAttachment(id, {
      ...dto,
      uploadedById: actor.sub,
    });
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

    await prisma.$transaction([
      prisma.rfqLineItem.deleteMany({ where: { rfqId: id } }),
      prisma.rfqLineItem.createMany({
        data: dto.lineItems.map((li, idx) => ({
          rfqId: id,
          lineCode: li.lineCode,
          name: li.name,
          description: li.description,
          quantity: li.quantity,
          uom: li.uom,
          sortPosition: li.sortPosition ?? idx,
        })),
      }),
    ]);

    return rfqRepository.findById(id);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// QUOTATION SERVICE
// ─────────────────────────────────────────────────────────────────────────────

class QuotationService {
  async submitQuotation(
    rfqId: string,
    dto: SubmitQuotationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);

    const isInvited = rfq.invitedVendors.some(
      (iv) => iv.vendorId === actor.vendorId,
    );
    if (!isInvited) throw new AppError("You are not invited to this RFQ", 403);

    if (!["OPEN", "PUBLISHED"].includes(rfq.status) && !dto.asDraft) {
      throw new AppError("Bidding is not open for this RFQ", 400);
    }

    if (
      rfq.requireTechnicalBid &&
      !dto.asDraft &&
      dto.isTechnicallyCompliant === undefined
    ) {
      throw new AppError(
        "Technical compliance declaration is required for this RFQ",
        400,
      );
    }

    const pendingRevision = await priceRevisionRepository.findPendingForVendor(
      rfqId,
      actor.vendorId!,
    );

    const lineItemMap = new Map(
      rfq.lineItems.map((li) => [li.id, Number(li.quantity)]),
    );
    const linesWithQty = dto.lines.map((l) => ({
      ...l,
      quantity: lineItemMap.get(l.rfqLineItemId) ?? 1,
    }));

    const invalidLine = dto.lines.find(
      (l) => !lineItemMap.has(l.rfqLineItemId),
    );
    if (invalidLine) {
      throw new AppError(
        `Line item ${invalidLine.rfqLineItemId} does not belong to this RFQ`,
        400,
      );
    }

    const { linesWithTotals, subtotal, totalGst, grand } =
      computeLineTotals(linesWithQty);

    const existing = await quotationRepository.findByRfqAndVendor(
      rfqId,
      actor.vendorId!,
    );

    let quotation;
    if (!existing) {
      const quotationCode = await generateQuotationCode();
      quotation = await quotationRepository.create({
        rfqId,
        vendorId: actor.vendorId!,
        quotationCode,
        lines: linesWithTotals,
        asDraft: dto.asDraft,
        warrantyMonths: dto.warrantyMonths,
        supportMonths: dto.supportMonths,
        paymentTerms: dto.paymentTerms,
        deliveryLeadDays: dto.deliveryLeadDays,
        commercialRemarks: dto.commercialRemarks,
        isTechnicallyCompliant: dto.isTechnicallyCompliant,
        technicalComplianceNote: dto.technicalComplianceNote,
        computedTotals: { subtotal, totalGst, grand },
      });
    } else {
      quotation = await quotationRepository.revise(
        existing.id,
        existing.version,
        {
          lines: linesWithTotals,
          asDraft: dto.asDraft,
          warrantyMonths: dto.warrantyMonths,
          supportMonths: dto.supportMonths,
          paymentTerms: dto.paymentTerms,
          deliveryLeadDays: dto.deliveryLeadDays,
          commercialRemarks: dto.commercialRemarks,
          isTechnicallyCompliant: dto.isTechnicallyCompliant,
          technicalComplianceNote: dto.technicalComplianceNote,
          computedTotals: { subtotal, totalGst, grand },
        },
      );
    }

    if (pendingRevision && !dto.asDraft) {
      void priceRevisionRepository
        .markCompleted(pendingRevision.id)
        .catch(() => {});
    }

    if (!dto.asDraft) {
      const action = existing ? "Quotation.Revised" : "Quotation.Submitted";
      activityFire(
        rfqId,
        existing
          ? `Revised quote received (v${quotation.version})`
          : "Quotation received",
        rfq.invitedVendors.find((iv) => iv.vendorId === actor.vendorId)?.vendor
          .tradingName,
        `Grand total: ${grand}`,
      );
      auditFire({
        entityType: "Quotation",
        entityId: quotation.id,
        action,
        performedByUserId: actor.sub,
        rfqId,
        vendorId: actor.vendorId,
        description: `${quotation.quotationCode} v${quotation.version} submitted — total ${grand}`,
        ipAddress: ip,
      });

      notifyFire([rfq.createdById], {
        title: "Quotation Received",
        bodyText: `${quotation.quotationCode} received for ${rfq.rfqCode}`,
        actionUrl: `/rfqs/${rfqId}`,
      });
    }

    return quotation;
  }

  async getQuotation(id: string, actor: JWTPayload) {
    const q = await quotationRepository.findById(id);
    if (!q) throw new AppError("Quotation not found", 404);

    if (actor.role === "VENDOR" && q.vendorId !== actor.vendorId) {
      throw new AppError("Quotation not found", 404);
    }

    return q;
  }

  async withdrawQuotation(
    rfqId: string,
    _dto: WithdrawQuotationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);

    if (!["OPEN", "PUBLISHED"].includes(rfq.status)) {
      throw new AppError(
        "Quotations can only be withdrawn while bidding is open",
        400,
      );
    }

    const existing = await quotationRepository.findByRfqAndVendor(
      rfqId,
      actor.vendorId!,
    );
    if (!existing) throw new AppError("No quotation found to withdraw", 404);
    if (existing.status === "WITHDRAWN")
      throw new AppError("Quotation is already withdrawn", 400);

    const withdrawn = await quotationRepository.withdraw(existing.id);

    auditFire({
      entityType: "Quotation",
      entityId: existing.id,
      action: "Quotation.Withdrawn",
      performedByUserId: actor.sub,
      rfqId,
      vendorId: actor.vendorId,
      description: `${existing.quotationCode} withdrawn`,
      ipAddress: ip,
    });

    return withdrawn;
  }

  async addDocument(
    rfqId: string,
    dto: AddQuotationDocumentDtoType,
    actor: JWTPayload,
  ) {
    assertVendor(actor);
    const existing = await quotationRepository.findByRfqAndVendor(
      rfqId,
      actor.vendorId!,
    );
    if (!existing) throw new AppError("No quotation found for this RFQ", 404);
    return quotationRepository.addDocument(existing.id, dto);
  }

  async listMyQuotations(
    actor: JWTPayload,
    params: VendorQuotationsQueryDtoType,
  ) {
    assertVendor(actor);
    return quotationRepository.findByVendor(actor.vendorId!, params);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// NEGOTIATION SERVICE
// ─────────────────────────────────────────────────────────────────────────────

class NegotiationService {
  async openNegotiation(
    rfqId: string,
    dto: OpenNegotiationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "EVALUATION") {
      throw new AppError(
        "Negotiations can only be opened during EVALUATION",
        400,
      );
    }

    const isInvited = rfq.invitedVendors.some(
      (iv) => iv.vendorId === dto.vendorId,
    );
    if (!isInvited)
      throw new AppError("Vendor is not invited to this RFQ", 400);

    const existing = await negotiationRepository.findByRfqAndVendor(
      rfqId,
      dto.vendorId,
      dto.roundNumber,
    );
    if (existing)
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

    const vendorUserIds = await prisma.vendorMember
      .findMany({
        where: { vendorId: dto.vendorId },
        select: { userId: true },
      })
      .then((r) => r.map((m) => m.userId));

    notifyFire(vendorUserIds, {
      title: "Negotiation Started",
      bodyText: `A buyer has opened a negotiation on ${rfq.rfqCode}`,
      actionUrl: `/vendor/negotiations`,
    });

    return negotiation;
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

    if (actor.role === "VENDOR" && actor.vendorId !== negotiation.vendorId) {
      throw new AppError(
        "Forbidden: you are not part of this negotiation",
        403,
      );
    }

    const authorType = actor.role === "BUYER" ? "BUYER" : "VENDOR";
    const message = await negotiationRepository.sendMessage(negotiationId, {
      messageText: dto.messageText,
      attachmentUrl: dto.attachmentUrl,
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

    return message;
  }

  async closeNegotiation(
    rfqId: string,
    negotiationId: string,
    dto: CloseNegotiationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const negotiation = await negotiationRepository.findById(negotiationId);
    if (!negotiation) throw new AppError("Negotiation not found", 404);
    if (negotiation.rfqId !== rfqId)
      throw new AppError("Negotiation not found", 404);
    if (negotiation.status !== "OPEN") {
      throw new AppError("Negotiation is already closed", 400);
    }

    const updated = await negotiationRepository.close(negotiationId, dto);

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

// ─────────────────────────────────────────────────────────────────────────────
// CLARIFICATION SERVICE
// ─────────────────────────────────────────────────────────────────────────────

class ClarificationService {
  async askClarification(
    rfqId: string,
    dto: AskClarificationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!rfq.allowClarifications) {
      throw new AppError("Clarifications are not allowed for this RFQ", 400);
    }
    if (!["OPEN", "PUBLISHED"].includes(rfq.status)) {
      throw new AppError(
        "Clarifications can only be submitted while bidding is open",
        400,
      );
    }

    const isInvited = rfq.invitedVendors.some(
      (iv) => iv.vendorId === actor.vendorId,
    );
    if (!isInvited) throw new AppError("You are not invited to this RFQ", 403);

    const clarification = await clarificationRepository.ask(
      rfqId,
      actor.vendorId!,
      dto,
    );

    activityFire(
      rfqId,
      "Clarification question received",
      rfq.invitedVendors.find((iv) => iv.vendorId === actor.vendorId)?.vendor
        .tradingName,
    );

    notifyFire([rfq.createdById], {
      title: "Clarification Request",
      bodyText: `A vendor has asked a question on ${rfq.rfqCode}`,
      actionUrl: `/rfqs/${rfqId}`,
    });

    auditFire({
      entityType: "Clarification",
      entityId: clarification.id,
      action: "Clarification.Asked",
      performedByUserId: actor.sub,
      rfqId,
      vendorId: actor.vendorId,
      description: "Clarification question submitted",
      ipAddress: ip,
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
    assertBuyer(actor);
    const clarification =
      await clarificationRepository.findById(clarificationId);
    if (!clarification) throw new AppError("Clarification not found", 404);
    if (clarification.rfqId !== rfqId)
      throw new AppError("Clarification not found", 404);
    if (clarification.status === "ANSWERED") {
      throw new AppError("This clarification has already been answered", 400);
    }

    const answered = await clarificationRepository.answer(clarificationId, {
      answerText: dto.answerText,
      isVisibleToAllVendors: dto.isVisibleToAllVendors,
    });

    activityFire(rfqId, "Clarification answered", actor.name);

    if (dto.isVisibleToAllVendors) {
      const rfq = await rfqRepository.findById(rfqId);
      if (rfq) {
        const allVendorIds = rfq.invitedVendors.map((iv) => iv.vendorId);
        const allUserIds = await prisma.vendorMember
          .findMany({
            where: { vendorId: { in: allVendorIds } },
            select: { userId: true },
          })
          .then((r) => r.map((m) => m.userId));
        notifyFire(allUserIds, {
          title: "Clarification Answered",
          bodyText: `A buyer has answered a clarification on ${rfq.rfqCode}`,
          actionUrl: `/vendor/rfqs/${rfqId}`,
        });
      }
    } else {
      const askerUserIds = await prisma.vendorMember
        .findMany({
          where: { vendorId: clarification.vendorId },
          select: { userId: true },
        })
        .then((r) => r.map((m) => m.userId));
      notifyFire(askerUserIds, {
        title: "Clarification Answered",
        bodyText: "Your clarification question has been answered",
        actionUrl: `/vendor/rfqs/${rfqId}`,
      });
    }

    auditFire({
      entityType: "Clarification",
      entityId: clarificationId,
      action: "Clarification.Answered",
      performedByUserId: actor.sub,
      rfqId,
      vendorId: clarification.vendorId,
      description: `Answer given${dto.isVisibleToAllVendors ? " (broadcast to all vendors)" : ""}`,
      ipAddress: ip,
    });

    return answered;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// PRICE REVISION SERVICE
// ─────────────────────────────────────────────────────────────────────────────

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
      description: `Price revision requested: ${dto.reasonText ?? "no reason given"}`,
      ipAddress: ip,
    });

    const vendorUserIds = await prisma.vendorMember
      .findMany({
        where: { vendorId: dto.vendorId },
        select: { userId: true },
      })
      .then((r) => r.map((m) => m.userId));

    notifyFire(vendorUserIds, {
      title: "Price Revision Requested",
      bodyText: `A buyer has requested a price revision for ${rfq.rfqCode}`,
      actionUrl: `/vendor/rfqs/${rfqId}`,
    });

    return revision;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// BID RANKING SERVICE
// ─────────────────────────────────────────────────────────────────────────────

class BidRankingService {
  async saveRankings(
    rfqId: string,
    dto: SaveBidRankingsDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (rfq.status !== "EVALUATION") {
      throw new AppError("Rankings can only be saved during EVALUATION", 400);
    }

    const rankings = await bidRankingRepository.upsertMany(rfqId, dto);

    auditFire({
      entityType: "BidRanking",
      entityId: rfqId,
      action: "BidRanking.Saved",
      performedByUserId: actor.sub,
      rfqId,
      description: `Rankings saved: ${dto.rankings.map((r) => r.rankLabel).join(", ")}`,
      ipAddress: ip,
    });

    return rankings;
  }

  async getRankings(rfqId: string, actor: JWTPayload) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    return bidRankingRepository.findByRfq(rfqId);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// PURCHASE ORDER SERVICE
// ─────────────────────────────────────────────────────────────────────────────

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
    if (rfq.status !== "AWARDED") {
      throw new AppError(
        "Purchase orders can only be generated for AWARDED RFQs",
        400,
      );
    }
    if (!rfq.awardedVendorId)
      throw new AppError("No awarded vendor on this RFQ", 400);

    const awardedQuote = rfq.quotations.find(
      (q) =>
        q.vendorId === rfq.awardedVendorId &&
        (q.status === "SUBMITTED" || q.status === "REVISED"),
    );
    if (!awardedQuote) {
      throw new AppError("Cannot find the awarded quotation", 400);
    }

    const poCode = await generatePoCode();

    const po = await purchaseOrderRepository.create({
      poCode,
      rfqId,
      vendorId: rfq.awardedVendorId,
      subtotalAmount: Number(awardedQuote.subtotalAmount),
      totalGstAmount: Number(awardedQuote.totalGstAmount),
      netPayableAmount: Number(awardedQuote.grandTotal),
      paymentTerms: dto.paymentTerms ?? awardedQuote.paymentTerms ?? undefined,
      deliveryTerms: dto.deliveryTerms,
      internalNotes: dto.internalNotes,
      expectedDeliveryDate: dto.expectedDeliveryDate,
      lineItems: awardedQuote.lines.map((l) => ({
        rfqLineItemId: l.rfqLineItemId,
        itemName: l.rfqLineItem.name,
        quantity: Number(l.rfqLineItem.quantity),
        uom: l.rfqLineItem.uom,
        unitPrice: Number(l.unitPrice),
        gstPercent: Number(l.gstPercent),
        lineTotal: Number(l.lineTotal),
      })),
    });

    await rfqRepository.close(rfqId);

    activityFire(rfqId, `PO ${poCode} generated`, actor.name);
    auditFire({
      entityType: "PurchaseOrder",
      entityId: po.id,
      action: "PurchaseOrder.Generated",
      performedByUserId: actor.sub,
      rfqId,
      vendorId: rfq.awardedVendorId,
      description: `${poCode} generated — net payable: ${Number(awardedQuote.grandTotal)}`,
      ipAddress: ip,
    });

    return po;
  }

  async getPurchaseOrder(id: string, actor: JWTPayload) {
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase Order not found", 404);

    if (actor.role === "VENDOR" && po.vendorId !== actor.vendorId) {
      throw new AppError("Purchase Order not found", 404);
    }

    return po;
  }

  async issuePurchaseOrder(id: string, actor: JWTPayload, ip?: string) {
    assertBuyerCanAward(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase Order not found", 404);
    if (po.status !== "DRAFT")
      throw new AppError("Only DRAFT POs can be issued", 400);

    const issued = await purchaseOrderRepository.issue(id);

    const vendorUserIds = await prisma.vendorMember
      .findMany({
        where: { vendorId: po.vendorId },
        select: { userId: true },
      })
      .then((r) => r.map((m) => m.userId));

    notifyFire(vendorUserIds, {
      title: "Purchase Order Issued",
      bodyText: `${po.poCode} has been issued. Please acknowledge receipt.`,
      actionUrl: `/vendor/purchase-orders`,
    });

    auditFire({
      entityType: "PurchaseOrder",
      entityId: id,
      action: "PurchaseOrder.Issued",
      performedByUserId: actor.sub,
      rfqId: po.rfqId,
      vendorId: po.vendorId,
      description: `${po.poCode} issued`,
      ipAddress: ip,
    });

    return issued;
  }

  async acknowledgePurchaseOrder(
    id: string,
    _dto: AcknowledgePurchaseOrderDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase Order not found", 404);
    if (po.vendorId !== actor.vendorId)
      throw new AppError("Purchase Order not found", 404);
    if (po.status !== "ISSUED")
      throw new AppError("Only ISSUED POs can be acknowledged", 400);

    const acknowledged = await purchaseOrderRepository.acknowledge(id);

    auditFire({
      entityType: "PurchaseOrder",
      entityId: id,
      action: "PurchaseOrder.Acknowledged",
      performedByUserId: actor.sub,
      rfqId: po.rfqId,
      vendorId: actor.vendorId,
      description: `${po.poCode} acknowledged by vendor`,
      ipAddress: ip,
    });

    return acknowledged;
  }

  async markDelivered(
    id: string,
    _dto: MarkDeliveredDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase Order not found", 404);
    if (po.status !== "ACKNOWLEDGED") {
      throw new AppError(
        "PO must be ACKNOWLEDGED before marking as delivered",
        400,
      );
    }

    const delivered = await purchaseOrderRepository.markDelivered(id);

    auditFire({
      entityType: "PurchaseOrder",
      entityId: id,
      action: "PurchaseOrder.Delivered",
      performedByUserId: actor.sub,
      rfqId: po.rfqId,
      vendorId: po.vendorId,
      description: `${po.poCode} marked as delivered`,
      ipAddress: ip,
    });

    return delivered;
  }

  async addDocument(id: string, dto: AddPoDocumentDtoType, actor: JWTPayload) {
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase Order not found", 404);

    if (actor.role === "VENDOR" && po.vendorId !== actor.vendorId) {
      throw new AppError("Purchase Order not found", 404);
    }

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

// ─────────────────────────────────────────────────────────────────────────────
// VENDOR DASHBOARD SERVICE
// ─────────────────────────────────────────────────────────────────────────────

class VendorDashboardService {
  async listInvitations(
    actor: JWTPayload,
    params: VendorInvitationsQueryDtoType,
  ) {
    assertVendor(actor);
    return rfqRepository.findVendorInvitations(actor.vendorId!, params);
  }

  async getAwardStatus(actor: JWTPayload) {
    assertVendor(actor);
    return prisma.rfq.findMany({
      where: {
        invitedVendors: { some: { vendorId: actor.vendorId } },
        status: "AWARDED",
      },
      select: {
        id: true,
        rfqCode: true,
        title: true,
        awardedVendorId: true,
        awardedAmount: true,
        awardedAt: true,
        awardNotes: true,
      },
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// VENDOR DIRECTORY SERVICE (buyer)
// ─────────────────────────────────────────────────────────────────────────────

class VendorDirectoryService {
  async list(params: VendorListQueryDtoType, actor: JWTPayload) {
    assertBuyer(actor);
    return vendorRepository.findActiveList(params);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// AUDIT LOG SERVICE
// ─────────────────────────────────────────────────────────────────────────────

class AuditLogService {
  async list(params: AuditLogQueryDtoType, actor: JWTPayload) {
    assertBuyer(actor);
    return auditLogRepository.findMany(params);
  }

  async listForRfq(rfqId: string, actor: JWTPayload) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    return auditLogRepository.findMany({
      page: 1,
      limit: 200,
      rfqId,
      vendorId: undefined,
      action: undefined,
      fromDate: undefined,
      toDate: undefined,
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// EXPORTS  (singleton instances)
// ─────────────────────────────────────────────────────────────────────────────

export const rfqService = new RfqService();
export const quotationService = new QuotationService();
export const negotiationService = new NegotiationService();
export const clarificationService = new ClarificationService();
export const priceRevisionService = new PriceRevisionService();
export const bidRankingService = new BidRankingService();
export const purchaseOrderService = new PurchaseOrderService();
export const vendorDashboardService = new VendorDashboardService();
export const vendorDirectoryService = new VendorDirectoryService();
export const auditLogService = new AuditLogService();
