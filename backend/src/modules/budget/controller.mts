import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts";
import { budgetService } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const budgetController = {
  list: asyncHandler(async (req, res) => {
    const data = await budgetService.list(
      (req.parsedQuery ?? req.query) as never,
      actor(req),
    );
    HttpResponse.ok(res, data, "Budgets fetched successfully");
  }),

  create: asyncHandler(async (req, res) => {
    const data = await budgetService.create(req.body, actor(req), req.ip);
    HttpResponse.created(res, data, "Budget saved successfully");
  }),

  update: asyncHandler(async (req, res) => {
    const id = req.params.id as string;
    const data = await budgetService.update(id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "Budget updated successfully");
  }),

  remove: asyncHandler(async (req, res) => {
    const id = req.params.id as string;
    const data = await budgetService.remove(id, actor(req), req.ip);
    HttpResponse.ok(res, data, "Budget deleted successfully");
  }),

  summary: asyncHandler(async (req, res) => {
    const id = req.params.id as string;
    const data = await budgetService.getSummary(id, actor(req));
    HttpResponse.ok(res, data, "Budget summary fetched successfully");
  }),

  transactions: asyncHandler(async (req, res) => {
    const data = await budgetService.listTransactions(
      (req.parsedQuery ?? req.query) as never,
      actor(req),
    );
    HttpResponse.ok(res, data, "Budget transactions fetched successfully");
  }),
};
