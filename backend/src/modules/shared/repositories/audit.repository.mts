import { prisma } from "@/lib/prisma.mts";
import type { AuditLogQueryDtoType } from "@/modules/audit/dto.mts";

export const auditLogRepository = {
  async create(data: {
    entityType: string;
    entityId: string;
    action: string;
    performedByUserId?: string;
    rfqId?: string;
    vendorId?: string;
    description?: string;
    changePayload?: object;
    ipAddress?: string;
    userAgent?: string;
  }) {
    return prisma.auditLog.create({ data });
  },

  async findMany(params: AuditLogQueryDtoType) {
    const { page, limit, rfqId, vendorId, action, fromDate, toDate } = params;
    const skip = (page - 1) * limit;

    const where = {
      ...(rfqId ? { rfqId } : {}),
      ...(vendorId ? { vendorId } : {}),
      ...(action
        ? { action: { contains: action, mode: "insensitive" as const } }
        : {}),
      ...(fromDate || toDate
        ? {
            occurredAt: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {}),
            },
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        select: {
          id: true,
          entityType: true,
          entityId: true,
          action: true,
          performedByUserId: true,
          rfqId: true,
          vendorId: true,
          description: true,
          ipAddress: true,
          occurredAt: true,
          performedBy: { select: { id: true, name: true } },
        },
        orderBy: { occurredAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.auditLog.count({ where }),
    ]);

    return {
      data: rows,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },
};
