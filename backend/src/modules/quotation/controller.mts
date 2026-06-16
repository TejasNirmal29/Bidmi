import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts";
import { quotationService } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const quotationController = {
  submitQuotation: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await quotationService.submitQuotation(
      rfqId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Quotation submitted successfully");
  }),
  getQuotation: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await quotationService.getQuotation(id, actor(req));
    HttpResponse.ok(res, data, "Quotation fetched successfully");
  }),
  withdrawQuotation: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await quotationService.withdrawQuotation(
      rfqId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Quotation withdrawn successfully");
  }),
  addDocument: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await quotationService.addDocument(
      rfqId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.created(res, data, "Document added to quotation successfully");
  }),
  deleteDocument: asyncHandler(async (req, res) => {
    const { rfqId, docId } = (req.parsedParams ?? req.params) as {
      rfqId: string;
      docId: string;
    };
    const data = await quotationService.deleteDocument(
      rfqId,
      docId,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Document removed successfully");
  }),
  replaceDocument: asyncHandler(async (req, res) => {
    const { rfqId, docId } = (req.parsedParams ?? req.params) as {
      rfqId: string;
      docId: string;
    };
    const data = await quotationService.replaceDocument(
      rfqId,
      docId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Document replaced successfully");
  }),
  listMyQuotations: asyncHandler(async (req, res) => {
    const data = await quotationService.listMyQuotations(
      (req.parsedQuery ?? req.query) as never,
      actor(req),
    );
    HttpResponse.ok(res, data, "Your quotations fetched successfully");
  }),
  listByRfq: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await quotationService.listByRfq(rfqId, actor(req));
    HttpResponse.ok(res, data, "RFQ quotations fetched successfully");
  }),
};
