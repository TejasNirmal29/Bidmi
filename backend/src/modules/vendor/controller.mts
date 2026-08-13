import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { buildVendorsExport } from "@/modules/platform-export.mts";
import HttpResponse from "@/utils/response.mts";
import { sendExcelAttachment } from "@/utils/exportFormat.mts";
import { vendorService } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const vendorDashboardController = {
  listInvitations: asyncHandler(async (req, res) => {
    const data = await vendorService.listInvitations(
      (req.parsedQuery ?? req.query) as never,
      actor(req),
    );
    HttpResponse.ok(res, data, "Vendor invitations compiled successfully");
  }),
  getAwardStatus: asyncHandler(async (req, res) => {
    const data = await vendorService.getAwardStatus(actor(req));
    HttpResponse.ok(res, data, "Award metrics compiled successfully");
  }),
  getProfile: asyncHandler(async (req, res) => {
    const data = await vendorService.getProfile(actor(req));
    HttpResponse.ok(res, data, "Vendor profile fetched successfully");
  }),
  updateProfile: asyncHandler(async (req, res) => {
    const data = await vendorService.updateProfile(
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Vendor profile updated successfully");
  }),
};

export const vendorDirectoryController = {
  list: asyncHandler(async (req, res) => {
    const data = await vendorService.list(
      (req.parsedQuery ?? req.query) as never,
      actor(req),
    );
    HttpResponse.ok(res, data, "Vendors fetched successfully");
  }),

  create: asyncHandler(async (req, res) => {
    const data = await vendorService.create(req.body, actor(req), req.ip);
    HttpResponse.created(res, data, "Vendor created successfully");
  }),

  sendLoginInvite: asyncHandler(async (req, res) => {
    const vendorId = req.params.id as string;
    const data = await vendorService.sendLoginInvite(vendorId, actor(req), req.ip);
    HttpResponse.ok(res, data, "Login invite sent successfully");
  }),

  deactivate: asyncHandler(async (req, res) => {
    const vendorId = req.params.id as string;
    const data = await vendorService.deactivate(vendorId, actor(req), req.ip);
    HttpResponse.ok(res, data, "Vendor deactivated successfully");
  }),

  export: asyncHandler(async (req, res) => {
    const buffer = await buildVendorsExport(actor(req));
    const stamp = new Date().toISOString().slice(0, 10);
    sendExcelAttachment(res, buffer, `bidmi-vendors-${stamp}.xlsx`);
  }),
};
