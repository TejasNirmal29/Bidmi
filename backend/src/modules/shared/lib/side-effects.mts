import { auditLogRepository } from "@/modules/shared/repositories/audit.repository.mts";

import { notificationRepository } from "@/modules/shared/repositories/notification.repository.mts";

import { rfqRepository } from "@/modules/rfq/repository.mts";

import { socketEmitterService } from "@/modules/realtime/services/socket-emitter.service.mts";

import type { NotificationSocketPayload } from "@/modules/realtime/types/events.mts";



function serializeNotification(

  row: Awaited<ReturnType<typeof notificationRepository.notifyUsers>>[number],

): NotificationSocketPayload {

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



async function emitUnreadCounts(userIds: string[]): Promise<void> {

  if (!socketEmitterService.isReady()) return;

  const unique = [...new Set(userIds)];

  await Promise.all(

    unique.map(async (userId) => {

      const count = await notificationRepository.countUnread(userId);

      socketEmitterService.emitUnreadCount(userId, count);

    }),

  );

}



export function auditFire(

  data: Parameters<typeof auditLogRepository.create>[0],

): void {

  void auditLogRepository

    .create(data)

    .catch((err) => console.error("[audit] failed:", err));

}



export function notifyFire(

  userIds: string[],

  data: Parameters<typeof notificationRepository.notifyUsers>[1],

): void {

  void (async () => {

    try {

      const created = await notificationRepository.notifyUsers(userIds, data);

      if (!created.length || !socketEmitterService.isReady()) return;



      for (const row of created) {

        socketEmitterService.emitNotificationNew(

          row.userId,

          serializeNotification(row),

        );

      }

      await emitUnreadCounts(userIds);

    } catch (err) {

      console.error("[notify] failed:", err);

    }

  })();

}



export async function notifyReadRealtime(

  userId: string,

  notification: NotificationSocketPayload,

): Promise<void> {

  if (!socketEmitterService.isReady()) return;

  socketEmitterService.emitNotificationUpdated(userId, notification);

  const count = await notificationRepository.countUnread(userId);

  socketEmitterService.emitUnreadCount(userId, count);

}



export async function notifyAllReadRealtime(userId: string): Promise<void> {

  if (!socketEmitterService.isReady()) return;

  socketEmitterService.emitUnreadCount(userId, 0);

}



export function activityFire(

  rfqId: string,

  eventLabel: string,

  actorName?: string,

  eventDetail?: string,

): void {

  void rfqRepository

    .addActivityEvent({ rfqId, eventLabel, actorName, eventDetail })

    .catch((err) => console.error("[activity] failed:", err));

}


