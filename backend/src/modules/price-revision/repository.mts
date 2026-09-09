import { prisma } from "@/lib/prisma.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { VENDOR_SUMMARY_SELECT } from "@/modules/shared/prisma/selects.mts";
import type { RequestPriceRevisionPayload } from "./types.mts";

const PRICE_REVISION_SELECT = {
  id: true,
  rfqId: true,
  vendorId: true,
  requestedById: true,
  reasonText: true,
  offeredAmount: true,
  respondBy: true,
  internalNote: true,
  status: true,
  requestedAt: true,
  respondedAt: true,
  vendor: { select: VENDOR_SUMMARY_SELECT },
} as const;

export const priceRevisionRepository = {
  async findById(id: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    return prisma.priceRevision.findFirst({
      where: { id, rfq: { organizationId } },
      select: PRICE_REVISION_SELECT,
    });
  },

  async create(payload: RequestPriceRevisionPayload & { rfqId: string }) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const rfq = await prisma.rfq.findFirst({
      where: { id: payload.rfqId, organizationId },
      select: { id: true },
    });
    if (!rfq) throw new AppError("RFQ not found", 404);

    return prisma.priceRevision.create({
      data: {
        rfqId: payload.rfqId,
        vendorId: payload.vendorId,
        requestedById: payload.requestedById,
        offeredAmount: payload.offeredAmount,
        reasonText: payload.reasonText,
        respondBy: payload.respondBy,
        internalNote: payload.internalNote,
        status: "PENDING",
      },
      select: PRICE_REVISION_SELECT,
    });
  },

  async markCompleted(id: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const respondedAt = new Date();
    const { count } = await prisma.priceRevision.updateMany({
      where: { id, rfq: { organizationId } },
      data: { status: "COMPLETED", respondedAt },
    });
    if (count === 0) throw new AppError("Price offer not found", 404);
    return { id, status: "COMPLETED", respondedAt };
  },

  async markDeclined(id: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const respondedAt = new Date();
    const { count } = await prisma.priceRevision.updateMany({
      where: { id, rfq: { organizationId } },
      data: { status: "DECLINED", respondedAt },
    });
    if (count === 0) throw new AppError("Price offer not found", 404);
    return { id, status: "DECLINED", respondedAt };
  },

  async expireAllPendingForRfq(rfqId: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    return prisma.priceRevision.updateMany({
      where: { rfqId, status: "PENDING", rfq: { organizationId } },
      data: { status: "EXPIRED" },
    });
  },

  async findPendingForVendor(rfqId: string, vendorId: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    return prisma.priceRevision.findFirst({
      where: { rfqId, vendorId, status: "PENDING", rfq: { organizationId } },
      select: PRICE_REVISION_SELECT,
    });
  },
};
