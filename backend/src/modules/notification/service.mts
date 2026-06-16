import { AppError } from "@/middlewares/error.middleware.mts";

import type { JWTPayload } from "@/modules/auth/interface.mts";

import {

  notifyAllReadRealtime,

  notifyReadRealtime,

} from "@/modules/shared/lib/side-effects.mts";

import { notificationRepository } from "@/modules/shared/repositories/notification.repository.mts";

import type { NotificationListQueryDtoType } from "./dto.mts";



function serializeNotification(row: {

  id: string;

  userId: string;

  title: string;

  bodyText: string;

  actionUrl: string | null;

  isRead: boolean;

  readAt: Date | null;

  createdAt: Date;

}) {

  return {

    id: row.id,

    userId: row.userId,

    title: row.title,

    bodyText: row.bodyText,

    actionUrl: row.actionUrl,

    isRead: row.isRead,

    readAt: row.readAt ? row.readAt.toISOString() : null,

    createdAt: row.createdAt.toISOString(),

  };

}



class NotificationService {

  async list(params: NotificationListQueryDtoType, actor: JWTPayload) {

    return notificationRepository.listForUser(actor.sub, params);

  }



  async unreadCount(actor: JWTPayload) {

    const count = await notificationRepository.countUnread(actor.sub);

    return { count };

  }



  async markRead(notificationId: string, actor: JWTPayload) {

    const updated = await notificationRepository.markRead(

      actor.sub,

      notificationId,

    );

    if (!updated) throw new AppError("Notification not found", 404);



    void notifyReadRealtime(actor.sub, serializeNotification(updated));

    return updated;

  }



  async markAllRead(actor: JWTPayload) {

    const count = await notificationRepository.markAllRead(actor.sub);

    void notifyAllReadRealtime(actor.sub);

    return { count };

  }

}



export const notificationService = new NotificationService();


