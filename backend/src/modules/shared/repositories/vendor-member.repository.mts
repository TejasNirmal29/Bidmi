import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";

export const vendorMemberRepository = {
  async findUserIdsByVendorIds(vendorIds: string[]): Promise<string[]> {
    if (!vendorIds.length) return [];
    const organizationId = getRequestOrganizationId();
    const rows = await prisma.vendorMember.findMany({
      where: {
        vendorId: { in: vendorIds },
        ...(organizationId
          ? { vendor: { organizationId } }
          : {}),
      },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  },

  async findUserIdsGroupedByVendorIds(
    vendorIds: string[],
  ): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    if (!vendorIds.length) return map;
    const organizationId = getRequestOrganizationId();
    const rows = await prisma.vendorMember.findMany({
      where: {
        vendorId: { in: vendorIds },
        ...(organizationId
          ? { vendor: { organizationId } }
          : {}),
      },
      select: { vendorId: true, userId: true },
    });
    for (const row of rows) {
      const list = map.get(row.vendorId);
      if (list) list.push(row.userId);
      else map.set(row.vendorId, [row.userId]);
    }
    return map;
  },
};
