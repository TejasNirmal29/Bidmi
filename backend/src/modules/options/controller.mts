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
    const data = await optionsService.getRfqFormOptions(actor(req));
    HttpResponse.ok(res, data, "RFQ form options fetched");
  }),

  updateRfqLists: asyncHandler(async (req, res) => {
    const data = await optionsService.updateRfqLists(
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Category and department lists updated");
  }),

  getPoBranding: asyncHandler(async (req, res) => {
    const data = await optionsService.getPoBranding(actor(req));
    HttpResponse.ok(res, data, "Purchase order branding fetched");
  }),

  updatePoBranding: asyncHandler(async (req, res) => {
    const data = await optionsService.updatePoBranding(
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Purchase order branding updated");
  }),
};
