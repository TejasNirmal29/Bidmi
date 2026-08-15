import path from "path";
import fs from "fs";
import type { Response, NextFunction } from "express";
import { prisma } from "@/lib/prisma.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";
import {
  commercialEnvelopeUnsealedForBuyer,
  quotesUnsealedForBuyer,
  vendorCanAccessRfq,
} from "@/modules/shared/lib/rfq-visibility.mts";
import { resolveIsTechnicalForDocumentType } from "@/modules/quotation/quotation-document-compliance.mts";
import { UPLOAD_BASE_DIR } from "@/middlewares/upload.mts";
import {
  isVendorVisiblePoDocument,
} from "@/modules/purchase-order/documents.mts";
import { isVendorVisiblePoStatus } from "@/modules/purchase-order/completeness.mts";

const RFQ_ACCESS_SELECT = {
  id: true,
  status: true,
  rfqType: true,
  vendorSelectionMode: true,
  isBlindBidding: true,
  requireTechnicalBid: true,
  commercialUnsealedAt: true,
  invitedVendors: { select: { vendorId: true } },
  documentRequirements: {
    select: {
      audience: true,
      documentType: true,
      isTechnical: true,
    },
  },
} as const;

async function loadRfqForAccess(rfqId: string) {
  return prisma.rfq.findUnique({
    where: { id: rfqId },
    select: RFQ_ACCESS_SELECT,
  });
}

function normalizeUploadUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("/uploads/")) return trimmed;
  return `/uploads/${trimmed.replace(/^\/+/, "")}`;
}

function uploaderPrefix(userId: string): string {
  return `u-${userId.slice(0, 8)}-`;
}

export function isUploaderOwnedPath(fileUrl: string, userId: string): boolean {
  const fileName = path.basename(fileUrl);
  return fileName.startsWith(uploaderPrefix(userId));
}

/**
 * Technical vs commercial is derived from RFQ requirements only —
 * never trust stored/client isTechnical flags for seal decisions.
 */
function isTechnicalQuotationDocForRfq(
  documentType: string | null | undefined,
  rfq: {
    documentRequirements?: Array<{
      audience?: string;
      documentType?: string;
      isTechnical?: boolean;
    }>;
  },
): boolean {
  return resolveIsTechnicalForDocumentType(
    documentType ?? "",
    rfq.documentRequirements ?? [],
  );
}

function assertBuyerMayReadQuotationDoc(
  rfq: Awaited<ReturnType<typeof loadRfqForAccess>>,
  documentType: string | null | undefined,
): void {
  if (!rfq) throw new AppError("Forbidden: file access denied", 403);

  const technical = isTechnicalQuotationDocForRfq(documentType, rfq);
  if (technical) return;

  // Non-technical / commercial docs: require both quote unseal and commercial envelope.
  if (!quotesUnsealedForBuyer(rfq) || !commercialEnvelopeUnsealedForBuyer(rfq)) {
    throw new AppError(
      "Forbidden: quotation documents are sealed until bidding closes",
      403,
    );
  }
}

/**
 * Returns true when the authenticated user may read the given upload URL.
 */
export async function assertUploadFileAccess(
  fileUrl: string,
  user: AuthRequest["user"],
): Promise<void> {
  const url = normalizeUploadUrl(fileUrl);

  if (url.includes("..")) {
    throw new AppError("Invalid file path", 400);
  }

  if (isUploaderOwnedPath(url, user.sub)) {
    return;
  }

  if (user.actorType === "BUYER") {
    const branding = await prisma.platformConfig.findUnique({
      where: { id: 1 },
      select: {
        companyLogoUrl: true,
        poLetterheadUrl: true,
        poFooterImageUrl: true,
      },
    });
    const brandingUrls = [
      branding?.companyLogoUrl,
      branding?.poLetterheadUrl,
      branding?.poFooterImageUrl,
    ]
      .filter((value): value is string => Boolean(value))
      .map((value) => normalizeUploadUrl(value));
    if (brandingUrls.includes(url)) return;
  }

  const [rfqAttachment, quotationDoc, vendorDoc, poDoc, negotiationMsg] =
    await Promise.all([
      prisma.rfqAttachment.findFirst({
        where: { fileUrl: url },
        select: { rfqId: true },
      }),
      prisma.quotationDocument.findFirst({
        where: { fileUrl: url },
        select: {
          documentType: true,
          quotation: { select: { rfqId: true, vendorId: true } },
        },
      }),
      prisma.vendorDocument.findFirst({
        where: { fileUrl: url },
        select: { vendorId: true },
      }),
      prisma.purchaseOrderDocument.findFirst({
        where: { fileUrl: url },
        select: {
          documentType: true,
          sendToVendor: true,
          purchaseOrder: {
            select: { rfqId: true, vendorId: true, status: true },
          },
        },
      }),
      prisma.negotiationMessage.findFirst({
        where: { attachmentUrl: url },
        select: {
          negotiation: { select: { rfqId: true, vendorId: true } },
        },
      }),
    ]);

  if (user.actorType === "BUYER") {
    if (rfqAttachment) {
      const rfq = await loadRfqForAccess(rfqAttachment.rfqId);
      if (rfq) return;
    }

    if (quotationDoc?.quotation) {
      const rfq = await loadRfqForAccess(quotationDoc.quotation.rfqId);
      assertBuyerMayReadQuotationDoc(rfq, quotationDoc.documentType);
      return;
    }

    if (poDoc?.purchaseOrder) {
      if (!poDoc.purchaseOrder.rfqId) return;
      const rfq = await loadRfqForAccess(poDoc.purchaseOrder.rfqId);
      if (rfq) return;
      return;
    }

    if (negotiationMsg?.negotiation) {
      const rfq = await loadRfqForAccess(negotiationMsg.negotiation.rfqId);
      if (rfq) return;
    }

    if (vendorDoc) {
      const vendor = await prisma.vendor.findUnique({
        where: { id: vendorDoc.vendorId },
        select: { id: true },
      });
      if (vendor) return;
    }

    throw new AppError("Forbidden: file access denied", 403);
  }

  if (user.actorType === "VENDOR" && user.vendorId) {
    if (vendorDoc && vendorDoc.vendorId === user.vendorId) return;

    if (rfqAttachment) {
      const rfq = await loadRfqForAccess(rfqAttachment.rfqId);
      if (rfq && vendorCanAccessRfq(rfq, user.vendorId)) return;
    }

    // Own vendor files only — never competitor quotation/PO/negotiation attachments.
    if (quotationDoc?.quotation?.vendorId === user.vendorId) return;
    if (
      poDoc?.purchaseOrder?.vendorId === user.vendorId &&
      isVendorVisiblePoStatus(poDoc.purchaseOrder.status) &&
      isVendorVisiblePoDocument({
        documentType: poDoc.documentType,
        sendToVendor: poDoc.sendToVendor,
      })
    ) {
      return;
    }
    if (negotiationMsg?.negotiation?.vendorId === user.vendorId) return;

    throw new AppError("Forbidden: file access denied", 403);
  }

  throw new AppError("Forbidden: file access denied", 403);
}

export function assertUploadEntityForUser(
  entity: string,
  user: AuthRequest["user"],
): void {
  const buyerEntities = new Set(["rfq", "po", "negotiation"]);
  const vendorEntities = new Set(["quotation", "vendor", "negotiation"]);

  if (user.actorType === "BUYER") {
    if (!buyerEntities.has(entity)) {
      throw new AppError(
        `Buyers cannot upload to entity type "${entity}".`,
        403,
      );
    }
    return;
  }

  if (user.actorType === "VENDOR") {
    if (!vendorEntities.has(entity)) {
      throw new AppError(
        `Vendors cannot upload to entity type "${entity}".`,
        403,
      );
    }
    return;
  }

  throw new AppError("Forbidden", 403);
}

export function createAuthenticatedUploadHandler() {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const fileUrl = req.path.startsWith("/uploads/")
        ? req.path
        : `/uploads${req.path.startsWith("/") ? req.path : `/${req.path}`}`;
      await assertUploadFileAccess(fileUrl, req.user);

      const relative = fileUrl.replace(/^\/uploads\//, "");
      const absolutePath = path.resolve(UPLOAD_BASE_DIR, relative);

      if (!absolutePath.startsWith(path.resolve(UPLOAD_BASE_DIR))) {
        throw new AppError("Invalid file path", 400);
      }

      if (!fs.existsSync(absolutePath)) {
        throw new AppError("File not found", 404);
      }

      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.sendFile(absolutePath);
    } catch (err) {
      next(err);
    }
  };
}
