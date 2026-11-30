import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import type { Prisma } from "@prisma/client";
import { enqueueEmail } from "@/modules/notification/email-outbox.mts";
import { z } from "zod";

const salesRecipientSchema = z.string().trim().email().max(254).transform((value) => value.toLowerCase());

function enterpriseInquiryNotificationRecipient(): string {
  const configured = process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL?.trim();
  if (!configured) throw new Error("ENTERPRISE_SALES_NOTIFICATION_EMAIL is required to accept Enterprise inquiries");
  return salesRecipientSchema.parse(configured);
}

function enterpriseInquiryUrl(inquiryId: string): string {
  let base: URL;
  try { base = new URL(process.env.FRONTEND_URL ?? ""); } catch { throw new Error("FRONTEND_URL must be configured for Enterprise inquiry notifications"); }
  if (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(base.hostname))) {
    throw new Error("FRONTEND_URL must use HTTPS except on loopback");
  }
  if (base.username || base.password) throw new Error("FRONTEND_URL cannot contain credentials");
  // Enterprise inquiries are reviewed from the Platform Billing enterprise tab.
  // The UI does not expose a per-inquiry detail route, so link to the authorized list.
  base.pathname = `${base.pathname.replace(/\/$/, "")}/platform/billing`;
  base.search = "";
  base.hash = "";
  return base.toString();
}

type EnterpriseInquiryCreate = Prisma.EnterpriseInquiryCreateInput & {
  selectedPlan?: "BASIC" | "BUSINESS" | "ENTERPRISE";
  interval?: "MONTH" | "YEAR";
};

export async function createInquiryWithAdminNotifications(
  tx: Prisma.TransactionClient,
  data: EnterpriseInquiryCreate,
) {
  const recipient = enterpriseInquiryNotificationRecipient();
  const { selectedPlan = "ENTERPRISE", interval = "MONTH", ...persistedData } = data;
  const inquiry = await tx.enterpriseInquiry.create({ data: persistedData });
  const inquiryUrl = enterpriseInquiryUrl(inquiry.id);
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

  await enqueueEmail(tx, {
    recipient,
    template: "ENTERPRISE_INQUIRY_RECEIVED",
    payload: {
      inquiryId: inquiry.id,
      organization: inquiry.organization,
      contactName: inquiry.contactName,
      email: inquiry.email,
      phone: inquiry.phone ?? null,
      selectedPlan,
      interval,
      inquiryUrl,
      submittedAt: inquiry.createdAt.toISOString(),
    },
    idempotencyKey: `enterprise-inquiry-email:${inquiry.id}`,
  });

  return inquiry;
}

export const enterpriseInquiryRepository = {
  async create(data: EnterpriseInquiryCreate) {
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
