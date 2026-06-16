import { prisma } from "@/lib/prisma.mts";
import { VENDOR_SUMMARY_SELECT } from "@/modules/shared/prisma/selects.mts";
import type { RequestPriceRevisionPayload } from "./types.mts";

// PRICE REVISION REPOSITORY
// ─────────────────────────────────────────────────────────────────────────────

export const priceRevisionRepository = {
  async findById(id: string) {
    return prisma.priceRevision.findUnique({
      where: { id },
      select: {
        id: true,
        rfqId: true,
        vendorId: true,
        requestedById: true,
        reasonText: true,
        respondBy: true,
        internalNote: true,
        status: true,
        requestedAt: true,
        respondedAt: true,
        vendor: { select: VENDOR_SUMMARY_SELECT },
      },
    });
  },

  async create(payload: RequestPriceRevisionPayload & { rfqId: string }) {
    return prisma.priceRevision.create({
      data: {
        rfqId: payload.rfqId,
        vendorId: payload.vendorId,
        requestedById: payload.requestedById,
        reasonText: payload.reasonText,
        respondBy: payload.respondBy,
        internalNote: payload.internalNote,
        status: "PENDING",
      },
      select: {
        id: true,
        rfqId: true,
        vendorId: true,
        requestedById: true,
        reasonText: true,
        respondBy: true,
        status: true,
        requestedAt: true,
        vendor: { select: VENDOR_SUMMARY_SELECT },
      },
    });
  },

  async markCompleted(id: string) {
    return prisma.priceRevision.update({
      where: { id },
      data: { status: "COMPLETED", respondedAt: new Date() },
      select: { id: true, status: true, respondedAt: true },
    });
  },

  async findPendingForVendor(rfqId: string, vendorId: string) {
    return prisma.priceRevision.findFirst({
      where: { rfqId, vendorId, status: "PENDING" },
      select: { id: true },
    });
  },
};

// ─────────────────────────────────────────────────────────────────────────────
