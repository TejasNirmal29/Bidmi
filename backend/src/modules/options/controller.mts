import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts";
import { optionsService } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const optionsController = {
  getVendorSelectionModes: asyncHandler(async (req, res) => {
    const data = optionsService.getVendorSelectionModes(
      (req.parsedQuery ?? req.query) as never,
    );
    HttpResponse.ok(res, data, "Vendor selection modes fetched");
  }),

  searchVendors: asyncHandler(async (req, res) => {
    const data = await optionsService.searchVendors(
      (req.parsedQuery ?? req.query) as never,
      actor(req),
    );
    HttpResponse.ok(res, data, "Vendors fetched");
  }),

  getRfqFormOptions: asyncHandler(async (req, res) => {
    const data = optionsService.getRfqFormOptions(actor(req));
    HttpResponse.ok(res, data, "RFQ form options fetched");
  }),
};
