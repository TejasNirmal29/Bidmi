import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts";
import { vendorDocumentService } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const vendorDocumentController = {
  list: asyncHandler(async (req, res) => {
    const { vendorId } = (req.parsedParams ?? req.params) as { vendorId: string };
    const data = await vendorDocumentService.list(vendorId, actor(req));
    HttpResponse.ok(res, data, "Vendor documents fetched");
  }),

  add: asyncHandler(async (req, res) => {
    const { vendorId } = (req.parsedParams ?? req.params) as { vendorId: string };
    const data = await vendorDocumentService.add(
      vendorId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.created(res, data, "Document uploaded");
  }),

  remove: asyncHandler(async (req, res) => {
    const { vendorId, id } = (req.parsedParams ?? req.params) as {
      vendorId: string;
      id: string;
    };
    const data = await vendorDocumentService.remove(
      vendorId,
      id,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Document removed");
  }),
};
