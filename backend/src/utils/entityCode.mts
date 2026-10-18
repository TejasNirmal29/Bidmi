import { prisma } from "@/lib/prisma.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";
import { AppError } from "@/middlewares/error.middleware.mts";

export type EntityCodeType = "RFQ" | "QUO" | "PO" | "VEN" | "IRV";

const ADVISORY_LOCK_IDS: Record<EntityCodeType, number> = {
  RFQ: 2001,
  QUO: 2002,
  PO: 2003,
  VEN: 2004,
  IRV: 2005,
};

function orgHash(organizationId: string): number {
  let h = 0;
  for (let i = 0; i < organizationId.length; i += 1) {
    h = (Math.imul(31, h) + organizationId.charCodeAt(i)) | 0;
  }
  return h;
}

/**
 * Generates a unique entity code using per-org, per-type advisory locks and EntityCounter upsert.
 * Format: {prefix}-{year}-{4-digit-sequence}
 */
export async function generateEntityCode(
  entityType: EntityCodeType,
  prefix: string,
  organizationId?: string,
): Promise<string> {
  const orgId = organizationId ?? getRequestOrganizationId();
  if (!orgId) throw new AppError("Organization context required", 403);

  const year = new Date().getFullYear();
  const lockId = ADVISORY_LOCK_IDS[entityType];
  const key2 = orgHash(orgId);

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockId}, ${key2})`;

    const counter = await tx.entityCounter.upsert({
      where: {
        organizationId_entityType_year: {
          organizationId: orgId,
          entityType,
          year,
        },
      },
      create: { organizationId: orgId, entityType, year, lastValue: 1 },
      update: { lastValue: { increment: 1 } },
    });

    return `${prefix}-${year}-${String(counter.lastValue).padStart(4, "0")}`;
  });
}
