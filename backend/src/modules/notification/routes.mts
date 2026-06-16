import { Router } from "express";
import { authenticate } from "@/middlewares/authMiddleware.mts";
import { notificationController } from "./controller.mts";
import {
  validateNotificationIdParam,
  validateNotificationListQuery,
} from "./validation.mts";

const router = Router();

router.get(
  "/notifications",
  authenticate,
  validateNotificationListQuery,
  notificationController.list,
);

router.get(
  "/notifications/unread-count",
  authenticate,
  notificationController.unreadCount,
);

router.post(
  "/notifications/mark-all-read",
  authenticate,
  notificationController.markAllRead,
);

router.patch(
  "/notifications/:id/read",
  authenticate,
  validateNotificationIdParam,
  notificationController.markRead,
);

export default router;
