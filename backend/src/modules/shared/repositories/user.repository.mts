import { prisma } from "@/lib/prisma.mts";

export const userRepository = {
  async findProcurementBuyerUserIds(): Promise<string[]> {
    const rows = await prisma.user.findMany({
      where: {
        role: "BUYER",
        isActive: true,
        buyerPermission: { in: ["PROCUREMENT_ADMIN", "PROCUREMENT_STAFF"] },
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  },
};
