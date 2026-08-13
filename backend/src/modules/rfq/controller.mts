import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts";
import { rfqService } from "./service.mts";
import { buildAllBidsExport, buildRfqDetailExport } from "./export.mts";
import { sendExcelAttachment } from "@/utils/exportFormat.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const rfqController = {
  listRfqs: asyncHandler(async (req, res) => {
    const data = await rfqService.listRfqs(
      (req.parsedQuery ?? req.query) as never,
      actor(req),
    );
    HttpResponse.ok(res, data, "RFQs fetched successfully");
  }),
  getRfq: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.getRfq(id, actor(req));
    HttpResponse.ok(res, data, "RFQ fetched successfully");
  }),
  createRfq: asyncHandler(async (req, res) => {
    const data = await rfqService.createRfq(req.body, actor(req), req.ip);
    HttpResponse.created(res, data, "RFQ created successfully");
  }),
  updateRfq: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.updateRfq(id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "RFQ updated successfully");
  }),
  publishRfq: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.publishRfq(id, actor(req), req.ip);
    HttpResponse.ok(res, data, "RFQ published successfully");
  }),
  openBidding: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.openBidding(id, actor(req), req.ip);
    HttpResponse.ok(res, data, "Bidding opened successfully");
  }),
  reopenBidding: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.reopenBidding(
      id,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Bidding reopened successfully");
  }),
  reopenRfq: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.reopenRfq(id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "RFQ reopened for re-evaluation");
  }),
  listBidRounds: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.listBidRounds(id, actor(req));
    HttpResponse.ok(res, data, "Bid rounds fetched successfully");
  }),
  compareBidRounds: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.compareBidRounds(id, actor(req));
    HttpResponse.ok(res, data, "Bid round comparison fetched successfully");
  }),
  completeRfq: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.completeRfq(id, actor(req), req.ip);
    HttpResponse.ok(res, data, "RFQ marked as completed");
  }),
  moveToEvaluation: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.moveToEvaluation(id, actor(req), req.ip);
    HttpResponse.ok(res, data, "RFQ moved to evaluation successfully");
  }),
  closeBidding: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.closeBidding(id, actor(req), req.ip);
    HttpResponse.ok(res, data, "Bidding closed successfully");
  }),
  awardRfq: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.awardRfq(id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "RFQ awarded successfully");
  }),
  cancelRfq: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.cancelRfq(id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "RFQ cancelled successfully");
  }),
  deleteRfq: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.deleteRfq(id, actor(req), req.ip);
    HttpResponse.ok(res, data, "RFQ deleted permanently");
  }),
  inviteVendor: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.inviteVendor(id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "Vendor invited successfully");
  }),
  addAttachment: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.addAttachment(id, req.body, actor(req));
    HttpResponse.created(res, data, "Attachment added successfully");
  }),
  deleteAttachment: asyncHandler(async (req, res) => {
    const { rfqId, id } = (req.parsedParams ?? req.params) as {
      rfqId: string;
      id: string;
    };
    await rfqService.deleteAttachment(rfqId, id, actor(req));
    HttpResponse.ok(res, { deleted: true }, "Attachment deleted successfully");
  }),
  upsertLineItems: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.upsertLineItems(id, req.body, actor(req));
    HttpResponse.ok(res, data, "Line items synchronized successfully");
  }),
  getDocumentRequirements: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.getDocumentRequirements(id, actor(req));
    HttpResponse.ok(res, data, "Document requirements fetched successfully");
  }),
  exportAllRfqs: asyncHandler(async (req, res) => {
    const buffer = await buildAllBidsExport(actor(req));
    const stamp = new Date().toISOString().slice(0, 10);
    sendExcelAttachment(res, buffer, `bidmi-all-bids-${stamp}.xlsx`);
  }),

  exportRfq: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const buffer = await buildRfqDetailExport(id, actor(req));
    const stamp = new Date().toISOString().slice(0, 10);
    sendExcelAttachment(res, buffer, `bidmi-rfq-${id.slice(0, 8)}-${stamp}.xlsx`);
  }),
};
