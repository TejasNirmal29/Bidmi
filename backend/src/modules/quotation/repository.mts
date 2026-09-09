import { prisma } from "@/lib/prisma.mts";
import { deleteUploadedFile } from "@/middlewares/upload.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import {
  QUOTATION_SELECT,
  QUOTATION_DOCUMENT_SELECT,
  mapLinesToCreate,
} from "@/modules/shared/prisma/selects.mts";
import type {
  CreateQuotationPayload,
  ReviseQuotationPayload,
} from "./types.mts";
import type {
  VendorQuotationsQueryDtoType,
  AddQuotationDocumentDtoType,
  ReplaceQuotationDocumentDtoType,
} from "./dto.mts";

export const quotationRepository = {
  async findByRfqAndVendor(rfqId: string, vendorId: string) {
    return prisma.quotation.findUnique({
      where: { rfqId_vendorId: { rfqId, vendorId } },
      select: QUOTATION_SELECT,
    });
  },

  async findById(id: string) {
    return prisma.quotation.findUnique({
      where: { id },
      select: QUOTATION_SELECT,
    });
  },

  async findByRfq(rfqId: string) {
    return prisma.quotation.findMany({
      where: { rfqId },
      select: QUOTATION_SELECT,
      orderBy: { updatedAt: "desc" },
    });
  },

  async findByVendor(vendorId: string, params: VendorQuotationsQueryDtoType) {
    const { page, limit, status } = params;
    const skip = (page - 1) * limit;
    const where = { vendorId, ...(status ? { status } : {}) };

    const [rows, total] = await Promise.all([
      prisma.quotation.findMany({
        where,
        select: QUOTATION_SELECT,
        orderBy: { updatedAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.quotation.count({ where }),
    ]);

    return {
      data: rows,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async create(
    payload: CreateQuotationPayload & {
      quotationCode: string;
      computedTotals: { subtotal: number; totalGst: number; grand: number };
    },
  ) {
    const {
      rfqId,
      vendorId,
      quotationCode,
      lines,
      asDraft,
      computedTotals,
      ...terms
    } = payload;
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const rfq = await prisma.rfq.findFirst({
      where: { id: rfqId, organizationId },
      select: { id: true },
    });
    if (!rfq) throw new AppError("RFQ not found", 404);
    const status = asDraft ? "DRAFT" : "SUBMITTED";
    const linesCreate = mapLinesToCreate(lines);

    return prisma.quotation.create({
      data: {
        organizationId,
        quotationCode,
        rfqId,
        vendorId,
        version: 1,
        status,
        subtotalAmount: computedTotals.subtotal,
        totalGstAmount: computedTotals.totalGst,
        grandTotal: computedTotals.grand,
        ...terms,
        submittedAt: status === "SUBMITTED" ? new Date() : null,
        lines: { create: linesCreate },
        ...(status === "SUBMITTED"
          ? {
              snapshots: {
                create: {
                  version: 1,
                  status: "SUBMITTED" as const,
                  grandTotal: computedTotals.grand,
                  snapshotPayload: { lines: linesCreate, ...terms } as object,
                },
              },
            }
          : {}),
      },
      select: QUOTATION_SELECT,
    });
  },

  async revise(
    id: string,
    currentVersion: number,
    payload: ReviseQuotationPayload & {
      computedTotals: { subtotal: number; totalGst: number; grand: number };
    },
  ) {
    const { lines, asDraft, computedTotals, currentStatus, ...terms } = payload;
    const submittedAlready =
      currentStatus === "SUBMITTED" || currentStatus === "REVISED";
    const status = asDraft
      ? submittedAlready
        ? currentStatus
        : "DRAFT"
      : currentStatus === "DRAFT" || !currentStatus
        ? "SUBMITTED"
        : "REVISED";
    const quietSave = Boolean(asDraft && submittedAlready);
    const newVersion = quietSave ? currentVersion : currentVersion + 1;
    const linesCreate = mapLinesToCreate(lines);
    const officialSubmit = !asDraft;

    return prisma.$transaction(async (tx) => {
      await tx.quotationLine.deleteMany({ where: { quotationId: id } });

      return tx.quotation.update({
        where: { id },
        data: {
          version: newVersion,
          status,
          subtotalAmount: computedTotals.subtotal,
          totalGstAmount: computedTotals.totalGst,
          grandTotal: computedTotals.grand,
          ...terms,
          submittedAt: officialSubmit ? new Date() : undefined,
          lines: { create: linesCreate },
          ...(officialSubmit
            ? {
                snapshots: {
                  create: {
                    version: newVersion,
                    status: status as "SUBMITTED" | "REVISED",
                    grandTotal: computedTotals.grand,
                    snapshotPayload: { lines: linesCreate, ...terms } as object,
                  },
                },
              }
            : {}),
        },
        select: QUOTATION_SELECT,
      });
    });
  },

  async withdraw(id: string) {
    return prisma.quotation.update({
      where: { id },
      data: { status: "WITHDRAWN" },
      select: QUOTATION_SELECT,
    });
  },

  async findActiveDocumentByType(quotationId: string, documentType: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    return prisma.quotationDocument.findFirst({
      where: {
        quotationId,
        documentType,
        replacedById: null,
        quotation: { organizationId },
      },
      select: QUOTATION_DOCUMENT_SELECT,
    });
  },

  async addDocument(
    quotationId: string,
    data: AddQuotationDocumentDtoType & {
      uploadedByUserId?: string;
      version?: number;
      checksum?: string;
    },
  ) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const quotation = await prisma.quotation.findFirst({
      where: { id: quotationId, organizationId },
      select: { id: true },
    });
    if (!quotation) throw new AppError("Quotation not found", 404);

    return prisma.quotationDocument.create({
      data: { quotationId, ...data },
      select: QUOTATION_DOCUMENT_SELECT,
    });
  },

  async findDocumentById(id: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    return prisma.quotationDocument.findFirst({
      where: { id, quotation: { organizationId } },
      include: {
        quotation: {
          select: { id: true, rfqId: true, vendorId: true, status: true },
        },
      },
    });
  },

  async replaceDocument(
    quotationId: string,
    oldDocId: string,
    data: ReplaceQuotationDocumentDtoType & {
      uploadedByUserId: string;
      documentType: string;
      isTechnical: boolean;
      version: number;
      checksum?: string;
    },
  ) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const superseded = await prisma.quotationDocument.findFirst({
      where: { id: oldDocId, quotation: { organizationId } },
      select: { fileUrl: true },
    });
    if (!superseded) throw new AppError("Document not found", 404);

    const created = await prisma.$transaction(async (tx) => {
      const next = await tx.quotationDocument.create({
        data: {
          quotationId,
          documentType: data.documentType,
          displayName: data.displayName,
          fileUrl: data.fileUrl,
          fileSizeBytes: data.fileSizeBytes,
          mimeType: data.mimeType,
          checksum: data.checksum,
          isTechnical: data.isTechnical,
          uploadedByUserId: data.uploadedByUserId,
          version: data.version,
        },
        select: QUOTATION_DOCUMENT_SELECT,
      });

      const { count } = await tx.quotationDocument.updateMany({
        where: { id: oldDocId, quotation: { organizationId } },
        data: { replacedById: next.id },
      });
      if (count === 0) throw new AppError("Document not found", 404);

      return next;
    });

    if (superseded.fileUrl) {
      deleteUploadedFile(superseded.fileUrl);
    }

    return created;
  },

  async deleteDocument(id: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const doc = await prisma.quotationDocument.findFirst({
      where: { id, quotation: { organizationId } },
      select: QUOTATION_DOCUMENT_SELECT,
    });
    if (!doc) return null;

    const { count } = await prisma.quotationDocument.deleteMany({
      where: { id, quotation: { organizationId } },
    });
    if (count === 0) return null;

    if (doc.fileUrl) deleteUploadedFile(doc.fileUrl);
    return doc;
  },
};
