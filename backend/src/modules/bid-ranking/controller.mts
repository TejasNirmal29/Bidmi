import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts";
import { bidRankingService } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const bidRankingController = {
  saveRankings: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await bidRankingService.saveRankings(
      rfqId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Bid rankings saved successfully");
  }),

  computeRankings: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await bidRankingService.computeRankings(
      rfqId,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Bid rankings computed from quotations");
  }),

  getRankings: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await bidRankingService.getRankings(rfqId, actor(req));
    HttpResponse.ok(res, data, "Bid rankings fetched successfully");
  }),

  getEvaluationResults: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await bidRankingService.getEvaluationResults(
      rfqId,
      actor(req),
    );
    HttpResponse.ok(res, data, "Evaluation results fetched successfully");
  }),

  updateVendorScores: asyncHandler(async (req, res) => {
    const { rfqId, vendorId } = (req.parsedParams ?? req.params) as {
      rfqId: string;
      vendorId: string;
    };
    const data = await bidRankingService.updateVendorScores(
      rfqId,
      vendorId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Vendor scores updated and rankings recalculated");
  }),

  rejectVendor: asyncHandler(async (req, res) => {
    const { rfqId, vendorId } = (req.parsedParams ?? req.params) as {
      rfqId: string;
      vendorId: string;
    };
    const data = await bidRankingService.rejectVendor(
      rfqId,
      vendorId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Vendor rejected and rankings recalculated");
  }),

  disqualifyVendor: asyncHandler(async (req, res) => {
    const { rfqId, vendorId } = (req.parsedParams ?? req.params) as {
      rfqId: string;
      vendorId: string;
    };
    const data = await bidRankingService.disqualifyVendor(
      rfqId,
      vendorId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Vendor disqualified and rankings recalculated");
  }),

  overrideRank: asyncHandler(async (req, res) => {
    const { rfqId, vendorId } = (req.parsedParams ?? req.params) as {
      rfqId: string;
      vendorId: string;
    };
    const data = await bidRankingService.overrideRank(
      rfqId,
      vendorId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Ranking override applied and recalculated");
  }),

  approveRankings: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await bidRankingService.approveRankings(
      rfqId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Rankings approved successfully");
  }),

  publishRankings: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await bidRankingService.publishRankings(
      rfqId,
      req.body,
      actor(req),
      req.ip,
    );
    HttpResponse.ok(res, data, "Rankings published to vendors");
  }),

  getVendorResult: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const user = actor(req);
    if (user.actorType !== "VENDOR" || !user.vendorId) {
      throw new AppError("Forbidden: vendor access required", 403);
    }
    const data = await bidRankingService.getVendorResult(
      rfqId,
      user.vendorId,
      user.organizationId,
    );
    HttpResponse.ok(res, data, "Vendor evaluation result fetched successfully");
  }),

  listVendorResults: asyncHandler(async (req, res) => {
    const user = actor(req);
    if (user.actorType !== "VENDOR" || !user.vendorId) {
      throw new AppError("Forbidden: vendor access required", 403);
    }
    const data = await bidRankingService.listVendorResults(user.vendorId);
    HttpResponse.ok(res, data, "Vendor evaluation results fetched successfully");
  }),
};
