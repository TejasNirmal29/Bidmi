import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts";
import { notificationService } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const notificationController = {
  list: asyncHandler(async (req, res) => {
    const data = await notificationService.list(
      (req.parsedQuery ?? req.query) as never,
      actor(req),
    );
    HttpResponse.ok(res, data, "Notifications fetched");
  }),

  unreadCount: asyncHandler(async (req, res) => {
    const data = await notificationService.unreadCount(actor(req));
    HttpResponse.ok(res, data, "Unread count fetched");
  }),

  markRead: asyncHandler(async (req, res) => {
    const id = req.params.id as string;
    const data = await notificationService.markRead(id, actor(req));
    HttpResponse.ok(res, data, "Notification marked as read");
  }),

  markAllRead: asyncHandler(async (req, res) => {
    const data = await notificationService.markAllRead(actor(req));
    HttpResponse.ok(res, data, "All notifications marked as read");
  }),
};
