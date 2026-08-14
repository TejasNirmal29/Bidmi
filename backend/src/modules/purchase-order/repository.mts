import { prisma } from "@/lib/prisma.mts";
import { VENDOR_SUMMARY_SELECT } from "@/modules/shared/prisma/selects.mts";
import type { AddPoDocumentDtoType } from "./dto.mts";

// PURCHASE ORDER REPOSITORY
// ─────────────────────────────────────────────────────────────────────────────

export const purchaseOrderRepository = {
  async findById(id: string) {
    return prisma.purchaseOrder.findUnique({
      where: { id },
      select: {
        id: true,
        poCode: true,
        rfqId: true,
        vendorId: true,
        subtotalAmount: true,
        totalGstAmount: true,
        netPayableAmount: true,
        paymentTerms: true,
        deliveryTerms: true,
        internalNotes: true,
        expectedDeliveryDate: true,
        issuedAt: true,
        acknowledgedAt: true,
        deliveredAt: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        vendor: { select: VENDOR_SUMMARY_SELECT },
        lineItems: true,
        documents: true,
      },
    });
  },

  async findByRfq(rfqId: string) {
    return prisma.purchaseOrder.findMany({
      where: { rfqId },
      select: {
        id: true,
        poCode: true,
        rfqId: true,
        vendorId: true,
        subtotalAmount: true,
        totalGstAmount: true,
        netPayableAmount: true,
        status: true,
        createdAt: true,
        vendor: { select: VENDOR_SUMMARY_SELECT },
      },
      orderBy: { createdAt: "desc" },
    });
  },

  async findByVendor(vendorId: string) {
    return prisma.purchaseOrder.findMany({
      where: { vendorId, status: { not: "DRAFT" } },
      select: {
        id: true,
        poCode: true,
        rfqId: true,
        vendorId: true,
        subtotalAmount: true,
        totalGstAmount: true,
        netPayableAmount: true,
        paymentTerms: true,
        deliveryTerms: true,
        expectedDeliveryDate: true,
        issuedAt: true,
        status: true,
        createdAt: true,
        rfq: { select: { rfqCode: true, title: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  },

  async create(data: {
    poCode: string;
    rfqId: string;
    vendorId: string;
    subtotalAmount: number;
    totalGstAmount: number;
    netPayableAmount: number;
    paymentTerms?: string;
    deliveryTerms?: string;
    internalNotes?: string;
    expectedDeliveryDate?: Date;
    lineItems: Array<{
      rfqLineItemId?: string;
      itemName: string;
      quantity: number;
      uom: string;
      unitPrice: number;
      gstPercent: number;
      lineTotal: number;
      warrantyMonths?: number;
    }>;
  }, client?: { purchaseOrder: typeof prisma.purchaseOrder }) {
    const { lineItems, ...poData } = data;
    const db = client ?? prisma;
    return db.purchaseOrder.create({
      data: { ...poData, status: "DRAFT", lineItems: { create: lineItems } },
      select: {
        id: true,
        poCode: true,
        rfqId: true,
        vendorId: true,
        subtotalAmount: true,
        totalGstAmount: true,
        netPayableAmount: true,
        status: true,
        createdAt: true,
        vendor: { select: VENDOR_SUMMARY_SELECT },
        lineItems: true,
      },
    });
  },

  async issue(id: string) {
    return prisma.purchaseOrder.update({
      where: { id },
      data: { status: "ISSUED", issuedAt: new Date() },
      select: { id: true, rfqId: true, status: true, issuedAt: true },
    });
  },

  async acknowledge(id: string) {
    return prisma.purchaseOrder.update({
      where: { id },
      data: { status: "ACKNOWLEDGED", acknowledgedAt: new Date() },
      select: { id: true, status: true, acknowledgedAt: true },
    });
  },

  async markDelivered(id: string) {
    return prisma.purchaseOrder.update({
      where: { id },
      data: { status: "DELIVERED", deliveredAt: new Date() },
      select: { id: true, status: true, deliveredAt: true },
    });
  },

  async cancel(id: string) {
    return prisma.purchaseOrder.update({
      where: { id },
      data: { status: "CANCELLED" },
      select: { id: true, status: true },
    });
  },

  async addDocument(
    purchaseOrderId: string,
    data: AddPoDocumentDtoType & { uploadedByUserId?: string },
  ) {
    return prisma.purchaseOrderDocument.create({
      data: { purchaseOrderId, ...data },
    });
  },
};

// ─────────────────────────────────────────────────────────────────────────────
