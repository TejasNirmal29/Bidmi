import { prisma } from "@/lib/prisma.mts";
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
    return prisma.priceRevision.findUnique({
      where: { id },
      select: PRICE_REVISION_SELECT,
    });
  },

  async create(payload: RequestPriceRevisionPayload & { rfqId: string }) {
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
    return prisma.priceRevision.update({
      where: { id },
      data: { status: "COMPLETED", respondedAt: new Date() },
      select: { id: true, status: true, respondedAt: true },
    });
  },

  async markDeclined(id: string) {
    return prisma.priceRevision.update({
      where: { id },
      data: { status: "DECLINED", respondedAt: new Date() },
      select: { id: true, status: true, respondedAt: true },
    });
  },

  async expireAllPendingForRfq(rfqId: string) {
    return prisma.priceRevision.updateMany({
      where: { rfqId, status: "PENDING" },
      data: { status: "EXPIRED" },
    });
  },

  async findPendingForVendor(rfqId: string, vendorId: string) {
    return prisma.priceRevision.findFirst({
      where: { rfqId, vendorId, status: "PENDING" },
      select: PRICE_REVISION_SELECT,
    });
  },
};
