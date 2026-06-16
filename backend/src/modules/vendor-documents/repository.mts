import { prisma } from "@/lib/prisma.mts";
import type { AddVendorDocumentDtoType } from "./dto.mts";

export const vendorDocumentRepository = {
  async listByVendor(vendorId: string) {
    return prisma.vendorDocument.findMany({
      where: { vendorId },
      orderBy: { uploadedAt: "desc" },
    });
  },

  async create(vendorId: string, data: AddVendorDocumentDtoType) {
    return prisma.vendorDocument.create({
      data: { vendorId, ...data },
    });
  },

  async findById(id: string) {
    return prisma.vendorDocument.findUnique({ where: { id } });
  },

  async delete(id: string) {
    return prisma.vendorDocument.delete({ where: { id } });
  },
};
