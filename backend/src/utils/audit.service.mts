import type { Prisma } from "@prisma/client";
import type { AuditAction } from "@/constants/main.mts";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";

export interface AuditLogInput {
  action: AuditAction;
  entityType: string;
  entityId: string;
  performedByUserId?: string;
  organizationId?: string | null;
  rfqId?: string;
  vendorId?: string;
  description?: string;
  changePayload?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
}

function toJsonObject(
  value: Record<string, unknown> | undefined,
): Prisma.InputJsonObject | undefined {
  if (!value) return undefined;
  const replacer = (_key: string, v: unknown) => {
    if (v === undefined) return null;
    if (v instanceof Date) return v.toISOString();
    return v;
  };
  return JSON.parse(JSON.stringify(value, replacer)) as Prisma.InputJsonObject;
}

function serializeError(err: unknown): string {
  if (err instanceof Error) {
    return JSON.stringify({
      message: err.message,
      name: err.name,
      stack: err.stack,
    });
  }
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

class AuditService {
  static async log(input: AuditLogInput): Promise<void> {
    try {
      const organizationId =
        input.organizationId !== undefined
          ? input.organizationId
          : getRequestOrganizationId();

      await prisma.auditLog.create({
        data: {
          action: input.action,
          entityType: input.entityType,
          entityId: input.entityId,
          performedByUserId: input.performedByUserId ?? null,
          organizationId: organizationId ?? null,
          rfqId: input.rfqId ?? null,
          vendorId: input.vendorId ?? null,
          description: input.description ?? null,
          changePayload: toJsonObject(input.changePayload),
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
        },
      });
    } catch (err) {
      process.stderr.write(
        `[AuditService] Failed to write audit log: ${JSON.stringify({
          action: input.action,
          entityId: input.entityId,
          error: serializeError(err),
        })}\n`,
      );
    }
  }
}

export default AuditService;
