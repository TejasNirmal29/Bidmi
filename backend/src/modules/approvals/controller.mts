import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts";
import { approvalService } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const approvalController = {
  listPending: asyncHandler(async (req, res) => {
    const data = await approvalService.listPending(actor(req));
    HttpResponse.ok(res, data, "Pending approvals fetched successfully");
  }),

  summary: asyncHandler(async (req, res) => {
    const data = await approvalService.summary(actor(req));
    HttpResponse.ok(res, data, "Approval summary fetched successfully");
  }),
};
