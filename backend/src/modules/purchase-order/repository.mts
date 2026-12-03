import { prisma, prismaUnscoped } from "@/lib/prisma.mts";
import type { Prisma } from "@prisma/client";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { DOCUMENT_FILE_SELECT } from "@/modules/shared/prisma/selects.mts";
import { VENDOR_SUMMARY_SELECT } from "@/modules/shared/prisma/selects.mts";
import { enqueueEmail } from "@/modules/notification/email-outbox.mts";
import { resolvePortalOrigin } from "@/lib/portalUrl.mts";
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
  vendorNameSnapshot: true,
  iravyaRequestId: true,
  iravyaSelectedTier: true,
  currency: true,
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
  iravyaRequest: { select: { requestCode: true, title: true } },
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
      gstInclusive: true,
      taxClassification: true,
      taxRuleCode: true,
      isTaxExempt: true,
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
  vendorNameSnapshot: true,
  iravyaRequestId: true,
  iravyaSelectedTier: true,
  currency: true,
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
  iravyaRequest: { select: { requestCode: true, title: true } },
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

  async findByIdForVendor(id: string, vendorId: string) {
    return prismaUnscoped.purchaseOrder.findFirst({
      where: {
        id,
        vendorId,
        status: { in: ["ISSUED", "ACKNOWLEDGED", "DELIVERED"] },
      },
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

  async findAllForBuyer(params: ListPurchaseOrdersQueryDtoType & { organizationId: string }) {
    const { page, limit, origin, status, organizationId } = params;
    const where: Prisma.PurchaseOrderWhereInput = {
      organizationId,
      origin: origin === "LIVE"
        ? { in: ["LIVE", "IRAVYA"] }
        : origin ?? { in: ["LIVE", "LEGACY", "IRAVYA"] },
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
    const { page, limit, origin } = params;
    const where: Prisma.PurchaseOrderWhereInput = {
      vendorId,
      status: { in: ["ISSUED", "ACKNOWLEDGED", "DELIVERED"] },
      ...(origin ? { origin } : {}),
    };

    const [data, total] = await Promise.all([
      prismaUnscoped.purchaseOrder.findMany({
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
      prismaUnscoped.purchaseOrder.count({ where }),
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

  async approvePendingWithOrganizationPolicy(input: {
    id: string;
    organizationId: string;
    actorUserId: string;
  }) {
    const approved = await prisma.$transaction(async (tx) => {
      const [organization] = await tx.$queryRaw<Array<{ allowAdminSelfApproval: boolean }>>`
        SELECT "allowAdminSelfApproval"
        FROM "organizations"
        WHERE "id" = ${input.organizationId} AND "deletedAt" IS NULL
        FOR SHARE
      `;
      if (!organization) throw new AppError("Organization not found", 404);

      const [purchaseOrder] = await tx.$queryRaw<Array<{
        id: string;
        organizationId: string;
        status: string;
        submittedByUserId: string | null;
      }>>`
        SELECT "id", "organizationId", "status", "submittedByUserId"
        FROM "purchase_orders"
        WHERE "id" = ${input.id} AND "organizationId" = ${input.organizationId}
        FOR UPDATE
      `;
      if (!purchaseOrder) throw new AppError("Purchase order not found", 404);
      if (purchaseOrder.status !== "PENDING_APPROVAL") {
        throw new AppError("This purchase order is no longer pending approval", 409);
      }
      if (!purchaseOrder.submittedByUserId) {
        throw new AppError(
          "This purchase order has no recorded submitter. Reject it and have it submitted again before approval.",
          400,
        );
      }
      if (
        purchaseOrder.submittedByUserId === input.actorUserId &&
        organization.allowAdminSelfApproval !== true
      ) {
        throw new AppError(
          "Your organization does not allow administrators to approve Purchase Orders they submitted. Ask an independent authorized approver to approve this PO.",
          403,
        );
      }

      await tx.purchaseOrder.update({
        where: { id: purchaseOrder.id },
        data: {
          status: "APPROVED",
          approvedAt: new Date(),
          approvedByUserId: input.actorUserId,
          rejectionReason: null,
        },
      });
      return true;
    });
    return approved ? this.findById(input.id) : null;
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
    organizationId?: string,
    origin?: string | null,
    iravyaPdf?: { filename: string; content: Buffer; contentType: string },
    vendorNameSnapshot?: string | null,
  ) {
    if (!organizationId) throw new AppError("Organization context required", 403);
    if (origin === "IRAVYA" && !iravyaPdf) throw new AppError("A final Iravya PO PDF is required before queuing vendor email", 500);
    return prismaUnscoped.$transaction(async (tx) => {
      const moved = await tx.purchaseOrder.updateMany({
        where: { id, organizationId, vendorId, status: "APPROVED" },
        data: {
          status: "ISSUED",
          issuedAt: new Date(),
          ...(origin === "IRAVYA" ? { vendorNameSnapshot: vendorNameSnapshot ?? null } : {}),
        },
      });
      if (moved.count === 0) return null;
      const vendorUpdated = await tx.vendor.updateMany({
        where: origin === "IRAVYA"
          ? {
              id: vendorId,
              status: "ACTIVE",
              isIravyaProcurementOnly: true,
              organization: { is: { isIravyaVendorTenant: true, deletedAt: null } },
            }
          : { id: vendorId, organizationId },
        data: {
          totalPoCount: { increment: 1 },
          cumulativePoValue: { increment: amount },
        },
      });
      if (vendorUpdated.count !== 1) throw new AppError("Purchase order vendor is no longer available", 409);
      if (parentPoId) {
        await tx.purchaseOrder.updateMany({
          where: {
            id: parentPoId,
            organizationId,
            status: { in: ["ISSUED", "ACKNOWLEDGED"] },
          },
          data: { status: "SUPERSEDED" },
        });
      }
      const issued = await tx.purchaseOrder.findFirst({
        where: { id, organizationId },
        select: PO_DETAIL_SELECT,
      });
      if (!issued) throw new AppError("Purchase order disappeared while issuing", 409);
      if (issued.vendor.primaryEmail) {
        const issuer = await tx.organization.findUnique({ where: { id: organizationId }, select: { name: true } });
        await enqueueEmail(tx, {
          recipient: issued.vendor.primaryEmail,
          template: "PURCHASE_ORDER_ISSUED",
          idempotencyKey: `purchase-order-issued:${issued.id}`,
          organizationId,
          payload: {
            poId: issued.id,
            poCode: issued.poCode,
            vendorName: issued.vendorNameSnapshot ?? issued.vendor.tradingName ?? "Vendor",
            ...(issuer?.name ? { organizationName: issuer.name } : {}),
            rfqCode: issued.rfq?.rfqCode ?? issued.iravyaRequest?.requestCode ?? "",
            rfqTitle: issued.rfq?.title ?? issued.iravyaRequest?.title ?? "Iravya Procurement",
            amountLabel: new Intl.NumberFormat("en-IN", { style: "currency", currency: issued.currency ?? issued.rfq?.currency ?? "INR", maximumFractionDigits: 2 }).format(Number(issued.netPayableAmount)),
            ...(origin === "IRAVYA"
              ? { origin: "IRAVYA", attachment: { filename: iravyaPdf!.filename, contentType: iravyaPdf!.contentType, contentBase64: iravyaPdf!.content.toString("base64") } }
              : { origin: origin ?? "LIVE", portalUrl: `${resolvePortalOrigin()}/vendor/purchase-orders/${issued.id}` }),
          },
        });
      }
      return issued;
    });
  },

  async acknowledgeIfIssued(id: string, vendorId: string) {
    const moved = await prismaUnscoped.purchaseOrder.updateMany({
      where: { id, vendorId, status: "ISSUED" },
      data: { status: "ACKNOWLEDGED", acknowledgedAt: new Date() },
    });
    if (moved.count === 0) return null;
    return this.findByIdForVendor(id, vendorId);
  },

  async deliverIfAcknowledged(id: string) {
    const moved = await prisma.purchaseOrder.updateMany({
      where: { id, status: "ACKNOWLEDGED" },
      data: { status: "DELIVERED", deliveredAt: new Date() },
    });
    if (moved.count === 0) return null;
    return this.findById(id);
  },

  async deliverIravyaIfIssued(id: string) {
    const moved = await prisma.purchaseOrder.updateMany({
      where: { id, origin: "IRAVYA", status: "ISSUED" },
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
