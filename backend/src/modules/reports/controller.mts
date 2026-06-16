import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { buildBuyerReportExport, buildVendorReportExport } from "@/modules/platform-export.mts";
import { sendExcelAttachment } from "@/utils/exportFormat.mts";
import HttpResponse from "@/utils/response.mts";
import type { ReportQueryDtoType } from "./dto.mts";
import { reportsService } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const reportsController = {
  getBuyerReport: asyncHandler(async (req, res) => {
    const data = await reportsService.getBuyerReport(
      (req.parsedQuery ?? req.query) as ReportQueryDtoType,
      actor(req),
    );
    HttpResponse.ok(res, data, "Buyer procurement report fetched successfully");
  }),

  getVendorReport: asyncHandler(async (req, res) => {
    const data = await reportsService.getVendorReport(
      (req.parsedQuery ?? req.query) as ReportQueryDtoType,
      actor(req),
    );
    HttpResponse.ok(res, data, "Vendor analytics report fetched successfully");
  }),

  exportBuyerReport: asyncHandler(async (req, res) => {
    const buffer = await buildBuyerReportExport(
      (req.parsedQuery ?? req.query) as ReportQueryDtoType,
      actor(req),
    );
    const stamp = new Date().toISOString().slice(0, 10);
    sendExcelAttachment(res, buffer, `bidmi-buyer-reports-${stamp}.xlsx`);
  }),

  exportVendorReport: asyncHandler(async (req, res) => {
    const buffer = await buildVendorReportExport(
      (req.parsedQuery ?? req.query) as ReportQueryDtoType,
      actor(req),
    );
    const stamp = new Date().toISOString().slice(0, 10);
    sendExcelAttachment(res, buffer, `bidmi-vendor-reports-${stamp}.xlsx`);
  }),
};
