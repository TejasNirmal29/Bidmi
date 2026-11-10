import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import type { Prisma } from "@prisma/client";

export async function createInquiryWithAdminNotifications(
  tx: Prisma.TransactionClient,
  data: Prisma.EnterpriseInquiryCreateInput,
) {
  const inquiry = await tx.enterpriseInquiry.create({ data });
  const recipients = await tx.user.findMany({
    where: { role: "PLATFORM_SUPER_ADMIN", isActive: true, organizationId: null },
    select: { id: true },
  });
  if (recipients.length) {
    await tx.notification.createMany({
      data: recipients.map(({ id }) => ({
        userId: id,
        title: "New Enterprise sales enquiry",
        bodyText: "A new Enterprise sales enquiry is ready for review.",
        actionUrl: "/platform/billing",
        dedupeKey: `enterprise-inquiry:${inquiry.id}:${id}`,
      })),
      skipDuplicates: true,
    });
  }
  return inquiry;
}

export const enterpriseInquiryRepository = {
  async create(data: Prisma.EnterpriseInquiryCreateInput) {
    return prisma.$transaction((tx) => createInquiryWithAdminNotifications(tx, data));
  },
  async findByIdempotencyKey(idempotencyKey: string) {
    return prisma.enterpriseInquiry.findUnique({ where: { idempotencyKey } });
  },
  async list(input: { status?: "NEW" | "CONTACTED" | "QUALIFIED" | "CLOSED"; limit: number; cursor?: string }) {
    const rows = await prisma.enterpriseInquiry.findMany({
      where: input.status ? { status: input.status } : undefined,
      take: input.limit + 1,
      ...(input.cursor ? { skip: 1, cursor: { id: input.cursor } } : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, organization: true, contactName: true, email: true, phone: true, message: true, status: true, createdAt: true, updatedAt: true },
    });
    const hasMore = rows.length > input.limit;
    const items = hasMore ? rows.slice(0, input.limit) : rows;
    return { items, nextCursor: hasMore ? items.at(-1)?.id ?? null : null };
  },
  async findById(id: string) {
    return prisma.enterpriseInquiry.findUnique({ where: { id } });
  },
  async updateStatus(id: string, expected: "NEW" | "CONTACTED" | "QUALIFIED" | "CLOSED", status: "CONTACTED" | "QUALIFIED" | "CLOSED") {
    const changed = await prisma.enterpriseInquiry.updateMany({ where: { id, status: expected }, data: { status } });
    if (changed.count !== 1) return null;
    return prisma.enterpriseInquiry.findUnique({ where: { id } });
  },
};
