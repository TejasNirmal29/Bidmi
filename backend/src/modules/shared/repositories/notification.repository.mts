import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";

const notificationSelect = {
  id: true,
  userId: true,
  title: true,
  bodyText: true,
  actionUrl: true,
  isRead: true,
  readAt: true,
  createdAt: true,
} as const;

export const notificationRepository = {
  async notifyUsers(
    userIds: string[],
    data: { title: string; bodyText: string; actionUrl?: string },
  ) {
    if (!userIds.length) return [];
    const uniqueUserIds = [...new Set(userIds)];
    const requestOrgId = getRequestOrganizationId();

    // When ALS has an org, never create inbox rows for users of another tenant.
    const users = await prisma.user.findMany({
      where: {
        id: { in: uniqueUserIds },
        ...(requestOrgId ? { organizationId: requestOrgId } : {}),
      },
      select: { id: true, organizationId: true },
    });
    if (!users.length) return [];

    return prisma.notification.createManyAndReturn({
      data: users.map((user) => ({
        userId: user.id,
        organizationId: user.organizationId ?? requestOrgId,
        ...data,
      })),
      select: notificationSelect,
    });
  },

  async listForUser(
    userId: string,
    params: { page: number; limit: number; unreadOnly?: boolean },
  ) {
    const { page, limit, unreadOnly } = params;
    const skip = (page - 1) * limit;
    const where = {
      userId,
      ...(unreadOnly ? { isRead: false } : {}),
    };

    const [rows, total, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        select: notificationSelect,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { userId, isRead: false } }),
    ]);

    return {
      data: rows,
      total,
      unreadCount,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async countUnread(userId: string) {
    return prisma.notification.count({
      where: { userId, isRead: false },
    });
  },

  async markRead(userId: string, notificationId: string) {
    const existing = await prisma.notification.findFirst({
      where: { id: notificationId, userId },
      select: { id: true, isRead: true },
    });
    if (!existing) return null;

    if (existing.isRead) {
      return prisma.notification.findUnique({
        where: { id: notificationId },
        select: notificationSelect,
      });
    }

    return prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true, readAt: new Date() },
      select: notificationSelect,
    });
  },

  async markAllRead(userId: string) {
    const result = await prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return result.count;
  },
};
