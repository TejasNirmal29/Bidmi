import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts";
import { priceRevisionService } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const priceRevisionController = {
  requestRevision: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await priceRevisionService.requestRevision(
      rfqId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.created(res, data, "Price revision requested successfully");
  }),
};
