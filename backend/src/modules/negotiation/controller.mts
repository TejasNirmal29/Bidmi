import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts";
import { negotiationService } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const negotiationController = {
  openNegotiation: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await negotiationService.openNegotiation(
      rfqId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.created(res, data, "Negotiation tracking initiated");
  }),
  sendMessage: asyncHandler(async (req, res) => {
    const { rfqId, id } = (req.parsedParams ?? req.params) as {
      rfqId: string;
      id: string;
    };
    const data = await negotiationService.sendMessage(
      rfqId,
      id,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.created(res, data, "Negotiation message sent");
  }),
  closeNegotiation: asyncHandler(async (req, res) => {
    const { rfqId, id } = (req.parsedParams ?? req.params) as {
      rfqId: string;
      id: string;
    };
    const data = await negotiationService.closeNegotiation(
      rfqId,
      id,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Negotiation closed successfully");
  }),
  listByRfq: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await negotiationService.listByRfq(rfqId, actor(req));
    HttpResponse.ok(res, data, "Negotiations fetched successfully");
  }),
  listAllForBuyer: asyncHandler(async (req, res) => {
    const query = (req.parsedQuery ?? req.query) as {
      scope?: "live" | "resolved" | "all";
    };
    const data = await negotiationService.listAllForBuyer(actor(req), {
      scope: query.scope ?? "live",
    });
    HttpResponse.ok(res, data, "Negotiation threads fetched successfully");
  }),
  listAllForVendor: asyncHandler(async (req, res) => {
    const query = (req.parsedQuery ?? req.query) as {
      scope?: "live" | "resolved" | "all";
    };
    const data = await negotiationService.listAllForVendor(actor(req), {
      scope: query.scope ?? "live",
    });
    HttpResponse.ok(res, data, "Negotiation threads fetched successfully");
  }),
};
