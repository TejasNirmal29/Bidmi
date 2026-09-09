import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";

export const userRepository = {
  async findProcurementBuyerUserIds(
    organizationId: string | null | undefined,
  ): Promise<string[]> {
    const orgId = requireOrganizationId(organizationId);
    const rows = await prisma.user.findMany({
      where: {
        organizationId: orgId,
        role: "BUYER",
        isActive: true,
        buyerPermission: { in: ["PROCUREMENT_ADMIN", "PROCUREMENT_STAFF"] },
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  },
};
