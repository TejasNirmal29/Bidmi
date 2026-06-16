import { prisma } from "@/lib/prisma.mts";

export type EntityCodeType = "RFQ" | "QUO" | "PO" | "VEN";

const ADVISORY_LOCK_IDS: Record<EntityCodeType, number> = {
  RFQ: 2001,
  QUO: 2002,
  PO: 2003,
  VEN: 2004,
};

/**
 * Generates a unique entity code using per-type advisory locks and EntityCounter upsert.
 * Format: {prefix}-{year}-{4-digit-sequence}
 */
export async function generateEntityCode(
  entityType: EntityCodeType,
  prefix: string,
): Promise<string> {
  const year = new Date().getFullYear();
  const lockId = ADVISORY_LOCK_IDS[entityType];

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockId})`;

    const counter = await tx.entityCounter.upsert({
      where: { entityType_year: { entityType, year } },
      create: { entityType, year, lastValue: 1 },
      update: { lastValue: { increment: 1 } },
    });

    return `${prefix}-${year}-${String(counter.lastValue).padStart(4, "0")}`;
  });
}
