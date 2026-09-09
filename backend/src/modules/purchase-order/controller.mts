import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts";
import { purchaseOrderService } from "./service.mts";
import type {
  ListPurchaseOrdersQueryDtoType,
  ListVendorPurchaseOrdersQueryDtoType,
} from "./dto.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const purchaseOrderController = {
  generatePurchaseOrder: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await purchaseOrderService.generatePurchaseOrder(
      rfqId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.created(res, data, "Purchase Order compiled successfully");
  }),
  listBuyerPurchaseOrders: asyncHandler(async (req, res) => {
    const query = (req.parsedQuery ??
      req.query) as ListPurchaseOrdersQueryDtoType;
    const data = await purchaseOrderService.listBuyerPurchaseOrders(
      actor(req),
      query,
    );
    HttpResponse.ok(res, data, "Purchase Orders fetched successfully");
  }),
  createLegacyPurchaseOrder: asyncHandler(async (req, res) => {
    const data = await purchaseOrderService.createLegacyPurchaseOrder(
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.created(res, data, "Old purchase order filed");
  }),
  exportPdf: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const file = await purchaseOrderService.exportPdf(id, actor(req));
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${file.filename.replace(/"/g, "")}"`,
    );
    res.send(file.buffer);
  }),
  getPurchaseOrder: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.getPurchaseOrder(id, actor(req));
    HttpResponse.ok(res, data, "Purchase Order fetched successfully");
  }),
  updatePurchaseOrder: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.updatePurchaseOrder(
      id,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Purchase Order updated successfully");
  }),
  submitForApproval: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.submitForApproval(
      id,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Purchase order submitted for approval");
  }),
  approvePurchaseOrder: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.approvePurchaseOrder(
      id,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Purchase order approved");
  }),
  rejectPurchaseOrder: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.rejectPurchaseOrder(
      id,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Purchase order returned to draft");
  }),
  amendPurchaseOrder: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.amendPurchaseOrder(
      id,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.created(res, data, "PO revision drafted");
  }),
  issuePurchaseOrder: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.issuePurchaseOrder(
      id,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Purchase Order sent to vendor");
  }),
  cancelPurchaseOrder: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.cancelPurchaseOrder(
      id,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Purchase Order cancelled successfully");
  }),
  acknowledgePurchaseOrder: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.acknowledgePurchaseOrder(
      id,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Purchase Order acknowledged successfully");
  }),
  markDelivered: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.markDelivered(
      id,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Delivery metrics logged successfully");
  }),
  getBudgetPreview: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const query = (req.parsedQuery ?? req.query) as {
      amount?: number;
      budgetLineId?: string;
      department?: string;
      category?: string;
      year?: number;
      month?: number;
    };
    const data = await purchaseOrderService.getBudgetPreview(id, actor(req), query);
    HttpResponse.ok(res, data, "Budget preview fetched successfully");
  }),
  addDocument: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.addDocument(id, req.body, actor(req));
    HttpResponse.created(res, data, "Document pinned to Purchase Order");
  }),
  updateDocument: asyncHandler(async (req, res) => {
    const params = (req.parsedParams ?? req.params) as {
      id: string;
      docId: string;
    };
    const data = await purchaseOrderService.updateDocument(
      params.id,
      params.docId,
      req.body,
      actor(req),
    );
    HttpResponse.ok(res, data, "Document updated");
  }),
  deleteDocument: asyncHandler(async (req, res) => {
    const params = (req.parsedParams ?? req.params) as {
      id: string;
      docId: string;
    };
    const data = await purchaseOrderService.deleteDocument(
      params.id,
      params.docId,
      actor(req),
    );
    HttpResponse.ok(res, data, "Document removed from Purchase Order");
  }),
  listMyPurchaseOrders: asyncHandler(async (req, res) => {
    const query = (req.parsedQuery ??
      req.query) as ListVendorPurchaseOrdersQueryDtoType;
    const data = await purchaseOrderService.listMyPurchaseOrders(
      actor(req),
      query,
    );
    HttpResponse.ok(res, data, "Vendor Purchase Orders fetched successfully");
  }),
};
