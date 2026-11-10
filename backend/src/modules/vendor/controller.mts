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
  listPlatformIravyaVendors: asyncHandler(async (req, res) => {
    const { iravyaProcurementService } = await import("@/modules/iravya-procurement/service.mts");
    const data = await iravyaProcurementService.listPlatformSourcingVendors((req.parsedQuery ?? req.query) as never);
    HttpResponse.ok(res, data, "Iravya Vendors fetched successfully");
  }),
  getPlatformIravyaVendor: asyncHandler(async (req, res) => {
    const { iravyaProcurementService } = await import("@/modules/iravya-procurement/service.mts");
    HttpResponse.ok(res, await iravyaProcurementService.getPlatformSourcingVendor(req.params.vendorId as string), "Iravya Vendor fetched successfully");
  }),
  createPlatformIravyaVendor: asyncHandler(async (req, res) => {
    const { vendor, catalogCategoryIds } = req.body;
    const data = await vendorService.createForPlatform(vendor, catalogCategoryIds, actor(req), req.ip);
    HttpResponse.created(res, data, "Iravya Vendor created successfully");
  }),
  updatePlatformIravyaVendor: asyncHandler(async (req, res) => {
    const { vendor, catalogCategoryIds } = req.body;
    await vendorService.updateForPlatform(req.params.vendorId as string, vendor, catalogCategoryIds, actor(req), req.ip);
    const { iravyaProcurementService } = await import("@/modules/iravya-procurement/service.mts");
    HttpResponse.ok(res, await iravyaProcurementService.getPlatformSourcingVendor(req.params.vendorId as string), "Iravya Vendor updated successfully");
  }),
  setPlatformIravyaVendorStatus: asyncHandler(async (req, res) => {
    const data = await vendorService.setPlatformIravyaVendorStatus(req.params.vendorId as string, req.body.status, actor(req), req.ip);
    HttpResponse.ok(res, data, `Iravya Vendor ${req.body.status === "ACTIVE" ? "activated" : "deactivated"} successfully`);
  }),
  createPlatformProcurementVendor: asyncHandler(async (req, res) => {
    const data = await vendorService.createForPlatformProcurementItem(req.body, req.params.id as string, req.params.itemId as string, actor(req), req.ip);
    HttpResponse.created(res, data, "Vendor master record created");
  }),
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

  getById: asyncHandler(async (req, res) => {
    const data = await vendorService.getById(req.params.id as string, actor(req));
    HttpResponse.ok(res, data, "Vendor fetched successfully");
  }),

  update: asyncHandler(async (req, res) => {
    const data = await vendorService.update(
      req.params.id as string,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Vendor updated successfully");
  }),

  bulkTemplate: asyncHandler(async (req, res) => {
    const buffer = await vendorService.bulkTemplate(actor(req));
    sendExcelAttachment(res, buffer, "bidmi-vendor-bulk-template.xlsx");
  }),

  bulkCreate: asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file?.buffer) {
      throw new AppError("Upload a .csv or .xlsx file", 400);
    }
    const data = await vendorService.bulkCreate(
      { buffer: file.buffer, originalname: file.originalname },
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Vendor bulk upload processed");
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

  reactivate: asyncHandler(async (req, res) => {
    const vendorId = req.params.id as string;
    const data = await vendorService.reactivate(vendorId, actor(req), req.ip);
    HttpResponse.ok(res, data, "Vendor reactivated successfully");
  }),

  export: asyncHandler(async (req, res) => {
    const buffer = await buildVendorsExport(actor(req));
    const stamp = new Date().toISOString().slice(0, 10);
    sendExcelAttachment(res, buffer, `bidmi-vendors-${stamp}.xlsx`);
  }),
};
