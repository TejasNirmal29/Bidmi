import { prisma } from "@/lib/prisma.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { AddVendorDocumentDtoType } from "./dto.mts";

export const vendorDocumentRepository = {
  async listByVendor(vendorId: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    return prisma.vendorDocument.findMany({
      where: { vendorId, vendor: { organizationId } },
      orderBy: { uploadedAt: "desc" },
    });
  },

  async create(vendorId: string, data: AddVendorDocumentDtoType) {
    return prisma.vendorDocument.create({
      data: { vendorId, ...data },
    });
  },

  async findById(id: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    return prisma.vendorDocument.findFirst({
      where: { id, vendor: { organizationId } },
    });
  },

  async delete(id: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const { count } = await prisma.vendorDocument.deleteMany({
      where: { id, vendor: { organizationId } },
    });
    if (count === 0) throw new AppError("Document not found", 404);
    return { id };
  },
};
