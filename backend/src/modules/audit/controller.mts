import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { buildAuditLogsExport } from "@/modules/platform-export.mts";
import HttpResponse from "@/utils/response.mts";
import { sendExcelAttachment } from "@/utils/exportFormat.mts";
import { auditLogService } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const auditLogController = {
  list: asyncHandler(async (req, res) => {
    const data = await auditLogService.list(
      (req.parsedQuery ?? req.query) as never,
      actor(req),
    );
    HttpResponse.ok(res, data, "Global system logs fetched successfully");
  }),
  listForRfq: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await auditLogService.listForRfq(rfqId, actor(req));
    HttpResponse.ok(res, data, "RFQ operational logs fetched successfully");
  }),

  export: asyncHandler(async (req, res) => {
    const buffer = await buildAuditLogsExport(
      (req.parsedQuery ?? req.query) as never,
      actor(req),
    );
    const stamp = new Date().toISOString().slice(0, 10);
    sendExcelAttachment(res, buffer, `bidmi-audit-logs-${stamp}.xlsx`);
  }),
};
