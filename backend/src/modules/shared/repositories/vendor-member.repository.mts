import { prisma } from "@/lib/prisma.mts";

export const vendorMemberRepository = {
  async findUserIdsByVendorIds(vendorIds: string[]): Promise<string[]> {
    if (!vendorIds.length) return [];
    const rows = await prisma.vendorMember.findMany({
      where: { vendorId: { in: vendorIds } },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  },
};
