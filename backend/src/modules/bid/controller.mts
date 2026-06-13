// src/modules/bid/controller.ts
// ─────────────────────────────────────────────────────────────────────────────
// HTTP layer only — no business logic, no Prisma.
//
// Conventions (mirrors enquiry/controller.mts exactly):
//   • Every handler validates with Zod, extracts actor from req.user
//   • Success: Leverages unified HttpResponse utility class
//   • Errors: thrown AppError propagates to the global error middleware
//   • IP is forwarded as req.ip for audit trails
//   • All route params are validated via the relevant Param DTO
// ─────────────────────────────────────────────────────────────────────────────

import type { Request, Response, NextFunction } from "express";
import { AppError } from "@/middlewares/error.middleware.mts";
import { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts"; 
import {
  rfqService,
  quotationService,
  negotiationService,
  clarificationService,
  priceRevisionService,
  bidRankingService,
  purchaseOrderService,
  vendorDashboardService,
  vendorDirectoryService,
  auditLogService,
} from "./service.mts";
import {
  CreateRfqDto,
  UpdateRfqDto,
  RfqListQueryDto,
  PublishRfqDto,
  ReopenBiddingDto,
  AwardRfqDto,
  CancelRfqDto,
  InviteVendorDto,
  AddRfqAttachmentDto,
  UpsertRfqLineItemsDto,
  SubmitQuotationDto,
  WithdrawQuotationDto,
  AddQuotationDocumentDto,
  OpenNegotiationDto,
  SendNegotiationMessageDto,
  CloseNegotiationDto,
  AskClarificationDto,
  AnswerClarificationDto,
  RequestPriceRevisionDto,
  SaveBidRankingsDto,
  GeneratePurchaseOrderDto,
  AcknowledgePurchaseOrderDto,
  MarkDeliveredDto,
  AddPoDocumentDto,
  VendorInvitationsQueryDto,
  VendorQuotationsQueryDto,
  VendorListQueryDto,
  AuditLogQueryDto,
  IdParamDto,
  RfqIdParamDto,
  RfqAndIdParamDto,
} from "./dto.mts";

// ─────────────────────────────────────────────────────────────────────────────
// Helper: extract typed actor from authenticated request
// ─────────────────────────────────────────────────────────────────────────────

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

// ─────────────────────────────────────────────────────────────────────────────
// RFQ CONTROLLER
// ─────────────────────────────────────────────────────────────────────────────

export const rfqController = {
  // GET /rfqs
  async listRfqs(req: Request, res: Response, next: NextFunction) {
    try {
      const query = RfqListQueryDto.parse(req.query);
      const data = await rfqService.listRfqs(query, actor(req));
      HttpResponse.ok(res, data, "RFQs fetched successfully");
    } catch (err) {
      next(err);
    }
  },

  // GET /rfqs/:id
  async getRfq(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const data = await rfqService.getRfq(id, actor(req));
      HttpResponse.ok(res, data, "RFQ fetched successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /rfqs
  async createRfq(req: Request, res: Response, next: NextFunction) {
    try {
      const dto = CreateRfqDto.parse(req.body);
      const data = await rfqService.createRfq(dto, actor(req), req.ip);
      HttpResponse.created(res, data, "RFQ created successfully");
    } catch (err) {
      next(err);
    }
  },

  // PATCH /rfqs/:id
  async updateRfq(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const dto = UpdateRfqDto.parse(req.body);
      const data = await rfqService.updateRfq(id, dto, actor(req), req.ip);
      HttpResponse.ok(res, data, "RFQ updated successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /rfqs/:id/publish
  async publishRfq(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const dto = PublishRfqDto.parse(req.body);
      const data = await rfqService.publishRfq(dto, id, actor(req), req.ip);
      HttpResponse.ok(res, data, "RFQ published successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /rfqs/:id/open
  async openBidding(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const data = await rfqService.openBidding(id, actor(req), req.ip);
      HttpResponse.ok(res, data, "Bidding opened successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /rfqs/:id/reopen
  async reopenBidding(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const dto = ReopenBiddingDto.parse(req.body);
      const data = await rfqService.reopenBidding(id, dto, actor(req), req.ip);
      HttpResponse.ok(res, data, "Bidding reopened successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /rfqs/:id/evaluate
  async moveToEvaluation(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const data = await rfqService.moveToEvaluation(id, actor(req), req.ip);
      HttpResponse.ok(res, data, "RFQ moved to evaluation successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /rfqs/:id/award
  async awardRfq(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const dto = AwardRfqDto.parse(req.body);
      const data = await rfqService.awardRfq(id, dto, actor(req), req.ip);
      HttpResponse.ok(res, data, "RFQ awarded successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /rfqs/:id/cancel
  async cancelRfq(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const dto = CancelRfqDto.parse(req.body);
      const data = await rfqService.cancelRfq(id, dto, actor(req), req.ip);
      HttpResponse.ok(res, data, "RFQ cancelled successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /rfqs/:id/invite-vendor
  async inviteVendor(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const dto = InviteVendorDto.parse(req.body);
      const data = await rfqService.inviteVendor(id, dto, actor(req), req.ip);
      HttpResponse.ok(res, data, "Vendor invited successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /rfqs/:id/attachments
  async addAttachment(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const dto = AddRfqAttachmentDto.parse(req.body);
      const data = await rfqService.addAttachment(id, dto, actor(req));
      HttpResponse.created(res, data, "Attachment added successfully");
    } catch (err) {
      next(err);
    }
  },

  // DELETE /rfqs/:rfqId/attachments/:id
  async deleteAttachment(req: Request, res: Response, next: NextFunction) {
    try {
      const { rfqId, id } = RfqAndIdParamDto.parse(req.params);
      await rfqService.deleteAttachment(rfqId, id, actor(req));
      HttpResponse.ok(res, { deleted: true }, "Attachment deleted successfully");
    } catch (err) {
      next(err);
    }
  },

  // PUT /rfqs/:id/line-items
  async upsertLineItems(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const dto = UpsertRfqLineItemsDto.parse(req.body);
      const data = await rfqService.upsertLineItems(id, dto, actor(req));
      HttpResponse.ok(res, data, "Line items synchronized successfully");
    } catch (err) {
      next(err);
    }
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// QUOTATION CONTROLLER
// ─────────────────────────────────────────────────────────────────────────────

export const quotationController = {
  // POST /rfqs/:rfqId/quotations
  async submitQuotation(req: Request, res: Response, next: NextFunction) {
    try {
      const { rfqId } = RfqIdParamDto.parse(req.params);
      const dto = SubmitQuotationDto.parse(req.body);
      const data = await quotationService.submitQuotation(
        rfqId,
        dto,
        actor(req),
        req.ip,
      );
      HttpResponse.ok(res, data, "Quotation submitted successfully");
    } catch (err) {
      next(err);
    }
  },

  // GET /quotations/:id
  async getQuotation(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const data = await quotationService.getQuotation(id, actor(req));
      HttpResponse.ok(res, data, "Quotation fetched successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /rfqs/:rfqId/quotations/withdraw
  async withdrawQuotation(req: Request, res: Response, next: NextFunction) {
    try {
      const { rfqId } = RfqIdParamDto.parse(req.params);
      const dto = WithdrawQuotationDto.parse(req.body);
      const data = await quotationService.withdrawQuotation(
        rfqId,
        dto,
        actor(req),
        req.ip,
      );
      HttpResponse.ok(res, data, "Quotation withdrawn successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /rfqs/:rfqId/quotations/documents
  async addDocument(req: Request, res: Response, next: NextFunction) {
    try {
      const { rfqId } = RfqIdParamDto.parse(req.params);
      const dto = AddQuotationDocumentDto.parse(req.body);
      const data = await quotationService.addDocument(rfqId, dto, actor(req));
      HttpResponse.created(res, data, "Document added to quotation successfully");
    } catch (err) {
      next(err);
    }
  },

  // GET /vendor/quotations
  async listMyQuotations(req: Request, res: Response, next: NextFunction) {
    try {
      const params = VendorQuotationsQueryDto.parse(req.query);
      const data = await quotationService.listMyQuotations(actor(req), params);
      HttpResponse.ok(res, data, "Your quotations fetched successfully");
    } catch (err) {
      next(err);
    }
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// NEGOTIATION CONTROLLER
// ─────────────────────────────────────────────────────────────────────────────

export const negotiationController = {
  // POST /rfqs/:rfqId/negotiations
  async openNegotiation(req: Request, res: Response, next: NextFunction) {
    try {
      const { rfqId } = RfqIdParamDto.parse(req.params);
      const dto = OpenNegotiationDto.parse(req.body);
      const data = await negotiationService.openNegotiation(
        rfqId,
        dto,
        actor(req),
        req.ip,
      );
      HttpResponse.created(res, data, "Negotiation tracking initiated");
    } catch (err) {
      next(err);
    }
  },

  // POST /rfqs/:rfqId/negotiations/:id/messages
  async sendMessage(req: Request, res: Response, next: NextFunction) {
    try {
      const { rfqId, id } = RfqAndIdParamDto.parse(req.params);
      const dto = SendNegotiationMessageDto.parse(req.body);
      const data = await negotiationService.sendMessage(
        rfqId,
        id,
        dto,
        actor(req),
        req.ip,
      );
      HttpResponse.created(res, data, "Negotiation message sent");
    } catch (err) {
      next(err);
    }
  },

  // POST /rfqs/:rfqId/negotiations/:id/close
  async closeNegotiation(req: Request, res: Response, next: NextFunction) {
    try {
      const { rfqId, id } = RfqAndIdParamDto.parse(req.params);
      const dto = CloseNegotiationDto.parse(req.body);
      const data = await negotiationService.closeNegotiation(
        rfqId,
        id,
        dto,
        actor(req),
        req.ip,
      );
      HttpResponse.ok(res, data, "Negotiation closed successfully");
    } catch (err) {
      next(err);
    }
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// CLARIFICATION CONTROLLER
// ─────────────────────────────────────────────────────────────────────────────

export const clarificationController = {
  // POST /rfqs/:rfqId/clarifications
  async askClarification(req: Request, res: Response, next: NextFunction) {
    try {
      const { rfqId } = RfqIdParamDto.parse(req.params);
      const dto = AskClarificationDto.parse(req.body);
      const data = await clarificationService.askClarification(
        rfqId,
        dto,
        actor(req),
        req.ip,
      );
      HttpResponse.created(res, data, "Clarification ticket created");
    } catch (err) {
      next(err);
    }
  },

  // POST /rfqs/:rfqId/clarifications/:id/answer
  async answerClarification(req: Request, res: Response, next: NextFunction) {
    try {
      const { rfqId, id } = RfqAndIdParamDto.parse(req.params);
      const dto = AnswerClarificationDto.parse(req.body);
      const data = await clarificationService.answerClarification(
        rfqId,
        id,
        dto,
        actor(req),
        req.ip,
      );
      HttpResponse.ok(res, data, "Clarification answered successfully");
    } catch (err) {
      next(err);
    }
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// PRICE REVISION CONTROLLER
// ─────────────────────────────────────────────────────────────────────────────

export const priceRevisionController = {
  // POST /rfqs/:rfqId/price-revisions
  async requestRevision(req: Request, res: Response, next: NextFunction) {
    try {
      const { rfqId } = RfqIdParamDto.parse(req.params);
      const dto = RequestPriceRevisionDto.parse(req.body);
      const data = await priceRevisionService.requestRevision(
        rfqId,
        dto,
        actor(req),
        req.ip,
      );
      HttpResponse.created(res, data, "Price revision requested successfully");
    } catch (err) {
      next(err);
    }
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// BID RANKING CONTROLLER
// ─────────────────────────────────────────────────────────────────────────────

export const bidRankingController = {
  // PUT /rfqs/:rfqId/rankings
  async saveRankings(req: Request, res: Response, next: NextFunction) {
    try {
      const { rfqId } = RfqIdParamDto.parse(req.params);
      const dto = SaveBidRankingsDto.parse(req.body);
      const data = await bidRankingService.saveRankings(
        rfqId,
        dto,
        actor(req),
        req.ip,
      );
      HttpResponse.ok(res, data, "Bid rankings saved successfully");
    } catch (err) {
      next(err);
    }
  },

  // GET /rfqs/:rfqId/rankings
  async getRankings(req: Request, res: Response, next: NextFunction) {
    try {
      const { rfqId } = RfqIdParamDto.parse(req.params);
      const data = await bidRankingService.getRankings(rfqId, actor(req));
      HttpResponse.ok(res, data, "Bid rankings fetched successfully");
    } catch (err) {
      next(err);
    }
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// PURCHASE ORDER CONTROLLER
// ─────────────────────────────────────────────────────────────────────────────

export const purchaseOrderController = {
  // POST /rfqs/:rfqId/purchase-orders
  async generatePurchaseOrder(req: Request, res: Response, next: NextFunction) {
    try {
      const { rfqId } = RfqIdParamDto.parse(req.params);
      const dto = GeneratePurchaseOrderDto.parse(req.body);
      const data = await purchaseOrderService.generatePurchaseOrder(
        rfqId,
        dto,
        actor(req),
        req.ip,
      );
      HttpResponse.created(res, data, "Purchase Order compiled successfully");
    } catch (err) {
      next(err);
    }
  },

  // GET /purchase-orders/:id
  async getPurchaseOrder(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const data = await purchaseOrderService.getPurchaseOrder(id, actor(req));
      HttpResponse.ok(res, data, "Purchase Order fetched successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /purchase-orders/:id/issue
  async issuePurchaseOrder(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const data = await purchaseOrderService.issuePurchaseOrder(
        id,
        actor(req),
        req.ip,
      );
      HttpResponse.ok(res, data, "Purchase Order issued successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /purchase-orders/:id/acknowledge
  async acknowledgePurchaseOrder(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const dto = AcknowledgePurchaseOrderDto.parse(req.body);
      const data = await purchaseOrderService.acknowledgePurchaseOrder(
        id,
        dto,
        actor(req),
        req.ip,
      );
      HttpResponse.ok(res, data, "Purchase Order acknowledged successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /purchase-orders/:id/deliver
  async markDelivered(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const dto = MarkDeliveredDto.parse(req.body);
      const data = await purchaseOrderService.markDelivered(
        id,
        dto,
        actor(req),
        req.ip,
      );
      HttpResponse.ok(res, data, "Delivery metrics logged successfully");
    } catch (err) {
      next(err);
    }
  },

  // POST /purchase-orders/:id/documents
  async addDocument(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = IdParamDto.parse(req.params);
      const dto = AddPoDocumentDto.parse(req.body);
      const data = await purchaseOrderService.addDocument(id, dto, actor(req));
      HttpResponse.created(res, data, "Document pinned to Purchase Order");
    } catch (err) {
      next(err);
    }
  },

  // GET /vendor/purchase-orders
  async listMyPurchaseOrders(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await purchaseOrderService.listMyPurchaseOrders(actor(req));
      HttpResponse.ok(res, data, "Vendor Purchase Orders fetched successfully");
    } catch (err) {
      next(err);
    }
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// VENDOR DASHBOARD CONTROLLER
// ─────────────────────────────────────────────────────────────────────────────

export const vendorDashboardController = {
  // GET /vendor/invitations
  async listInvitations(req: Request, res: Response, next: NextFunction) {
    try {
      const params = VendorInvitationsQueryDto.parse(req.query);
      const data = await vendorDashboardService.listInvitations(
        actor(req),
        params,
      );
      HttpResponse.ok(res, data, "Vendor invitations compiled successfully");
    } catch (err) {
      next(err);
    }
  },

  // GET /vendor/award-status
  async getAwardStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await vendorDashboardService.getAwardStatus(actor(req));
      HttpResponse.ok(res, data, "Award metrics compiled successfully");
    } catch (err) {
      next(err);
    }
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// AUDIT LOG CONTROLLER
// ─────────────────────────────────────────────────────────────────────────────

export const auditLogController = {
  // GET /audit-logs
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const params = AuditLogQueryDto.parse(req.query);
      const data = await auditLogService.list(params, actor(req));
      HttpResponse.ok(res, data, "Global system logs fetched successfully");
    } catch (err) {
      next(err);
    }
  },

  // GET /rfqs/:rfqId/audit-logs
  async listForRfq(req: Request, res: Response, next: NextFunction) {
    try {
      const { rfqId } = RfqIdParamDto.parse(req.params);
      const data = await auditLogService.listForRfq(rfqId, actor(req));
      HttpResponse.ok(res, data, "RFQ operational logs fetched successfully");
    } catch (err) {
      next(err);
    }
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// VENDOR DIRECTORY CONTROLLER (buyer)
// ─────────────────────────────────────────────────────────────────────────────

export const vendorDirectoryController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const params = VendorListQueryDto.parse(req.query);
      const data = await vendorDirectoryService.list(params, actor(req));
      HttpResponse.ok(res, data, "Vendors fetched successfully");
    } catch (err) {
      next(err);
    }
  },
};