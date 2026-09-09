import { prisma } from "@/lib/prisma.mts";
import type { Prisma } from "@prisma/client";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { DOCUMENT_FILE_SELECT } from "@/modules/shared/prisma/selects.mts";
import { VENDOR_SUMMARY_SELECT } from "@/modules/shared/prisma/selects.mts";
import type {
  AddPoDocumentDtoType,
  ListPurchaseOrdersQueryDtoType,
  ListVendorPurchaseOrdersQueryDtoType,
} from "./dto.mts";
import type { GeneratePurchaseOrderPayload } from "./types.mts";

const PO_VENDOR_SELECT = {
  ...VENDOR_SUMMARY_SELECT,
  gstNumber: true,
  primaryPhone: true,
  primaryContactName: true,
  secondaryEmail: true,
  addressLine1: true,
  addressLine2: true,
  city: true,
  state: true,
  pincode: true,
} as const;

const PO_ADDRESS_SELECT = {
  billingCompanyName: true,
  billingContactName: true,
  billingPhone: true,
  billingAddress: true,
  billingCity: true,
  billingState: true,
  billingPincode: true,
  billingGstNumber: true,
  shippingSameAsBilling: true,
  shippingCompanyName: true,
  shippingContactName: true,
  shippingPhone: true,
  shippingAddress: true,
  shippingCity: true,
  shippingState: true,
  shippingPincode: true,
  shippingGstNumber: true,
} as const;

const PO_DETAIL_SELECT = {
  id: true,
  organizationId: true,
  poCode: true,
  rfqId: true,
  vendorId: true,
  subtotalAmount: true,
  totalGstAmount: true,
  netPayableAmount: true,
  paymentTerms: true,
  deliveryTerms: true,
  termsAndConditions: true,
  internalNotes: true,
  ...PO_ADDRESS_SELECT,
  expectedDeliveryDate: true,
  validUntil: true,
  issuedAt: true,
  submittedAt: true,
  submittedByUserId: true,
  approvedAt: true,
  approvedByUserId: true,
  acknowledgedAt: true,
  deliveredAt: true,
  rejectionReason: true,
  amendmentReason: true,
  parentPoId: true,
  revisionNumber: true,
  budgetLineId: true,
  budgetCommittedAt: true,
  budgetSpentAt: true,
  status: true,
  origin: true,
  createdAt: true,
  updatedAt: true,
  vendor: { select: PO_VENDOR_SELECT },
  rfq: {
    select: {
      id: true,
      rfqCode: true,
      title: true,
      currency: true,
      deliveryLocation: true,
      requestingDept: true,
      category: true,
      status: true,
    },
  },
  lineItems: {
    select: {
      id: true,
      purchaseOrderId: true,
      rfqLineItemId: true,
      itemName: true,
      itemDescription: true,
      quantity: true,
      uom: true,
      unitPrice: true,
      gstPercent: true,
      discountPercent: true,
      lineTotal: true,
      warrantyMonths: true,
      rfqLineItem: { select: { description: true } },
    },
  },
  documents: {
    select: {
      ...DOCUMENT_FILE_SELECT,
      sendToVendor: true,
    },
    orderBy: { uploadedAt: "desc" as const },
  },
} as const;

const PO_LIST_SELECT = {
  id: true,
  organizationId: true,
  poCode: true,
  rfqId: true,
  vendorId: true,
  subtotalAmount: true,
  totalGstAmount: true,
  netPayableAmount: true,
  status: true,
  origin: true,
  revisionNumber: true,
  parentPoId: true,
  issuedAt: true,
  acknowledgedAt: true,
  deliveredAt: true,
  createdAt: true,
  vendor: { select: VENDOR_SUMMARY_SELECT },
  rfq: { select: { rfqCode: true, title: true, currency: true } },
} as const;

export type PurchaseOrderDetail = Prisma.PurchaseOrderGetPayload<{
  select: typeof PO_DETAIL_SELECT;
}>;

export const purchaseOrderRepository = {
  async findById(id: string) {
    return prisma.purchaseOrder.findUnique({
      where: { id },
      select: PO_DETAIL_SELECT,
    });
  },

  async findByRfq(rfqId: string) {
    return prisma.purchaseOrder.findMany({
      where: { rfqId },
      select: PO_LIST_SELECT,
      orderBy: { createdAt: "desc" },
    });
  },

  async findOpenChild(parentPoId: string) {
    return prisma.purchaseOrder.findFirst({
      where: {
        parentPoId,
        status: { notIn: ["CANCELLED", "SUPERSEDED"] },
      },
      select: { id: true, poCode: true, status: true },
    });
  },

  async findByPoCode(poCode: string) {
    return prisma.purchaseOrder.findFirst({
      where: { poCode },
      select: { id: true },
    });
  },

  async findAllForBuyer(params: ListPurchaseOrdersQueryDtoType) {
    const { page, limit, origin, status } = params;
    const where: Prisma.PurchaseOrderWhereInput = {
      ...(origin ? { origin } : {}),
      ...(status ? { status } : {}),
    };

    const [data, total] = await Promise.all([
      prisma.purchaseOrder.findMany({
        where,
        select: PO_LIST_SELECT,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.purchaseOrder.count({ where }),
    ]);

    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  },

  async findByVendor(
    vendorId: string,
    params: ListVendorPurchaseOrdersQueryDtoType,
  ) {
    const { page, limit } = params;
    const where: Prisma.PurchaseOrderWhereInput = {
      vendorId,
      status: { in: ["ISSUED", "ACKNOWLEDGED", "DELIVERED"] },
    };

    const [data, total] = await Promise.all([
      prisma.purchaseOrder.findMany({
        where,
        select: {
          ...PO_LIST_SELECT,
          paymentTerms: true,
          deliveryTerms: true,
          expectedDeliveryDate: true,
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.purchaseOrder.count({ where }),
    ]);

    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  },

  async create(
    data: GeneratePurchaseOrderPayload,
    client?: { purchaseOrder: typeof prisma.purchaseOrder },
  ) {
    const { lineItems, organizationId: _payloadOrgId, ...poData } = data;
    // Never trust client-supplied organizationId — ALS is authoritative.
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const db = client ?? prisma;
    return db.purchaseOrder.create({
      data: {
        ...poData,
        organizationId,
        status: poData.status ?? "DRAFT",
        origin: poData.origin ?? "LIVE",
        lineItems: lineItems.length ? { create: lineItems } : undefined,
      },
      select: PO_DETAIL_SELECT,
    });
  },

  async updateDraft(
    id: string,
    data: Omit<
      Partial<GeneratePurchaseOrderPayload>,
      "lineItems" | "poCode" | "rfqId" | "vendorId"
    >,
  ) {
    return prisma.purchaseOrder.update({
      where: { id },
      data,
      select: PO_DETAIL_SELECT,
    });
  },

  async replaceLineItems(
    id: string,
    lineItems: GeneratePurchaseOrderPayload["lineItems"],
    totals: {
      subtotalAmount: number;
      totalGstAmount: number;
      netPayableAmount: number;
    },
  ) {
    return prisma.$transaction(async (tx) => {
      await tx.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: id } });
      if (lineItems.length) {
        await tx.purchaseOrderLine.createMany({
          data: lineItems.map((line) => ({
            purchaseOrderId: id,
            ...line,
          })),
        });
      }
      return tx.purchaseOrder.update({
        where: { id },
        data: totals,
        select: PO_DETAIL_SELECT,
      });
    });
  },

  async updateStatus(
    id: string,
    data: {
      status: GeneratePurchaseOrderPayload["status"] | "PENDING_APPROVAL" | "APPROVED" | "SUPERSEDED" | "CANCELLED";
      submittedAt?: Date | null;
      submittedByUserId?: string | null;
      approvedAt?: Date | null;
      approvedByUserId?: string | null;
      rejectionReason?: string | null;
      issuedAt?: Date | null;
    },
    expectedStatus?: string | string[],
  ) {
    const moved = await prisma.purchaseOrder.updateMany({
      where: expectedStatus
        ? {
            id,
            status: Array.isArray(expectedStatus)
              ? { in: expectedStatus as never }
              : (expectedStatus as never),
          }
        : { id },
      data,
    });
    if (moved.count === 0) return null;
    return this.findById(id);
  },

  async issueIfApproved(id: string) {
    const moved = await prisma.purchaseOrder.updateMany({
      where: { id, status: "APPROVED" },
      data: { status: "ISSUED", issuedAt: new Date() },
    });
    if (moved.count === 0) return null;
    return this.findById(id);
  },

  async issueApprovedWithVendorStats(
    id: string,
    vendorId: string,
    amount: number,
    parentPoId?: string | null,
  ) {
    return prisma.$transaction(async (tx) => {
      const moved = await tx.purchaseOrder.updateMany({
        where: { id, status: "APPROVED" },
        data: { status: "ISSUED", issuedAt: new Date() },
      });
      if (moved.count === 0) return null;
      await tx.vendor.update({
        where: { id: vendorId },
        data: {
          totalPoCount: { increment: 1 },
          cumulativePoValue: { increment: amount },
        },
      });
      if (parentPoId) {
        await tx.purchaseOrder.updateMany({
          where: {
            id: parentPoId,
            status: { in: ["ISSUED", "ACKNOWLEDGED"] },
          },
          data: { status: "SUPERSEDED" },
        });
      }
      return tx.purchaseOrder.findUnique({
        where: { id },
        select: PO_DETAIL_SELECT,
      });
    });
  },

  async acknowledgeIfIssued(id: string) {
    const moved = await prisma.purchaseOrder.updateMany({
      where: { id, status: "ISSUED" },
      data: { status: "ACKNOWLEDGED", acknowledgedAt: new Date() },
    });
    if (moved.count === 0) return null;
    return this.findById(id);
  },

  async deliverIfAcknowledged(id: string) {
    const moved = await prisma.purchaseOrder.updateMany({
      where: { id, status: "ACKNOWLEDGED" },
      data: { status: "DELIVERED", deliveredAt: new Date() },
    });
    if (moved.count === 0) return null;
    return this.findById(id);
  },

  async cancelIfCancellable(id: string) {
    const moved = await prisma.purchaseOrder.updateMany({
      where: {
        id,
        status: { in: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "ISSUED"] },
      },
      data: { status: "CANCELLED" },
    });
    if (moved.count === 0) return null;
    return this.findById(id);
  },

  async cancelCancellableWithVendorStats(
    id: string,
    vendorId: string,
    amount: number,
  ) {
    return prisma.$transaction(async (tx) => {
      const issued = await tx.purchaseOrder.updateMany({
        where: { id, status: { in: ["ISSUED", "ACKNOWLEDGED"] } },
        data: { status: "CANCELLED" },
      });
      if (issued.count === 1) {
        await tx.vendor.update({
          where: { id: vendorId },
          data: {
            totalPoCount: { decrement: 1 },
            cumulativePoValue: { decrement: amount },
          },
        });
        return tx.purchaseOrder.findUnique({
          where: { id },
          select: PO_DETAIL_SELECT,
        });
      }
      const other = await tx.purchaseOrder.updateMany({
        where: {
          id,
          status: { in: ["DRAFT", "PENDING_APPROVAL", "APPROVED"] },
        },
        data: { status: "CANCELLED" },
      });
      if (other.count === 0) return null;
      return tx.purchaseOrder.findUnique({
        where: { id },
        select: PO_DETAIL_SELECT,
      });
    });
  },

  async incrementVendorPoStats(vendorId: string, amount: number) {
    return prisma.vendor.update({
      where: { id: vendorId },
      data: {
        totalPoCount: { increment: 1 },
        cumulativePoValue: { increment: amount },
      },
    });
  },

  async decrementVendorPoStats(vendorId: string, amount: number) {
    return prisma.vendor.update({
      where: { id: vendorId },
      data: {
        totalPoCount: { decrement: 1 },
        cumulativePoValue: { decrement: amount },
      },
    });
  },

  async addDocument(
    purchaseOrderId: string,
    data: AddPoDocumentDtoType & { uploadedByUserId?: string; sendToVendor?: boolean },
  ) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const po = await prisma.purchaseOrder.findFirst({
      where: { id: purchaseOrderId, organizationId },
      select: { id: true },
    });
    if (!po) throw new AppError("Purchase order not found", 404);

    return prisma.purchaseOrderDocument.create({
      data: { purchaseOrderId, ...data },
    });
  },

  async updateDocument(
    purchaseOrderId: string,
    documentId: string,
    data: { sendToVendor: boolean },
  ) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    return prisma.purchaseOrderDocument.updateMany({
      where: {
        id: documentId,
        purchaseOrderId,
        purchaseOrder: { organizationId },
      },
      data,
    });
  },

  async deleteDocument(purchaseOrderId: string, documentId: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    return prisma.purchaseOrderDocument.deleteMany({
      where: {
        id: documentId,
        purchaseOrderId,
        purchaseOrder: { organizationId },
      },
    });
  },
};
