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
import { hasFeature, type PlanFeatureKey } from "@/lib/planLimits.mts";

const RFQ_ACCESS_SELECT = {
  id: true,
  organizationId: true,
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

function assertSameOrg(
  resourceOrgId: string | null | undefined,
  actorOrgId: string | null | undefined,
): void {
  if (!resourceOrgId || !actorOrgId || resourceOrgId !== actorOrgId) {
    throw new AppError("Forbidden: file access denied", 403);
  }
}

async function assertFeatureForOrganization(user: AuthRequest["user"], feature: PlanFeatureKey): Promise<void> {
  if (!user.organizationId || !(await hasFeature(user.organizationId, feature))) {
    throw new AppError(`File access requires the ${feature} plan feature.`, 403);
  }
}

function normalizeUploadUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("/uploads/")) return trimmed;
  return `/uploads/${trimmed.replace(/^\/+/, "")}`;
}

function uploaderPrefix(userId: string): string {
  return `u-${userId}-`;
}

export function isUploaderOwnedPath(fileUrl: string, userId: string): boolean {
  const fileName = path.basename(fileUrl);
  return fileName.startsWith(uploaderPrefix(userId));
}

/** Reject client-supplied file URLs that the actor did not upload. */
export function assertUploaderOwnedFile(
  fileUrl: string | null | undefined,
  userId: string,
): void {
  if (!fileUrl) return;
  if (!isUploaderOwnedPath(fileUrl, userId)) {
    throw new AppError(
      "Forbidden: fileUrl must reference a file you uploaded",
      403,
    );
  }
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

  const uploaderOwnsPath = isUploaderOwnedPath(url, user.sub);

  if (user.actorType === "BUYER") {
    const { platformConfigRepository } = await import(
      "@/modules/shared/repositories/platform-config.repository.mts"
    );
    const branding = await platformConfigRepository.getPoBranding(
      user.organizationId,
    );
    if (branding.companyLogoUrl && normalizeUploadUrl(branding.companyLogoUrl) === url) {
      await assertFeatureForOrganization(user, "whiteLabel");
      return;
    }
    if ([branding.poLetterheadUrl, branding.poFooterImageUrl]
      .some((value) => value && normalizeUploadUrl(value) === url)) {
      await assertFeatureForOrganization(user, "purchaseOrders");
      return;
    }
  }

  const [rfqAttachment, quotationDoc, vendorDoc, poDoc, negotiationMsg, procurementAttachment] =
    await Promise.all([
      prisma.rfqAttachment.findFirst({
        where: { fileUrl: url },
        select: { rfqId: true },
      }),
      prisma.quotationDocument.findFirst({
        where: { fileUrl: url },
        select: {
          documentType: true,
          quotation: {
            select: { rfqId: true, vendorId: true, organizationId: true },
          },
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
            select: {
              rfqId: true,
              vendorId: true,
              status: true,
              organizationId: true,
            },
          },
        },
      }),
      prisma.negotiationMessage.findFirst({
        where: { attachmentUrl: url },
        select: {
          negotiation: {
            select: { rfqId: true, vendorId: true, organizationId: true },
          },
        },
      }),
      prisma.iravyaServiceRequestAttachment.findFirst({
        where: { fileUrl: url },
        select: { request: { select: { organizationId: true } } },
      }),
    ]);
  const isLinkedResource = Boolean(rfqAttachment || quotationDoc || vendorDoc || poDoc || negotiationMsg || procurementAttachment);

  if (user.actorType === "BUYER") {
    if (rfqAttachment) {
      const rfq = await loadRfqForAccess(rfqAttachment.rfqId);
      if (rfq) {
        assertSameOrg(rfq.organizationId, user.organizationId);
        await assertFeatureForOrganization(user, "rfq");
        return;
      }
    }

    if (quotationDoc?.quotation) {
      assertSameOrg(
        quotationDoc.quotation.organizationId,
        user.organizationId,
      );
      await assertFeatureForOrganization(user, "bidSubmission");
      const rfq = await loadRfqForAccess(quotationDoc.quotation.rfqId);
      assertBuyerMayReadQuotationDoc(rfq, quotationDoc.documentType);
      return;
    }

    if (poDoc?.purchaseOrder) {
      assertSameOrg(poDoc.purchaseOrder.organizationId, user.organizationId);
      await assertFeatureForOrganization(user, "purchaseOrders");
      if (!poDoc.purchaseOrder.rfqId) return;
      const rfq = await loadRfqForAccess(poDoc.purchaseOrder.rfqId);
      if (rfq) {
        assertSameOrg(rfq.organizationId, user.organizationId);
      }
      return;
    }

    if (negotiationMsg?.negotiation) {
      assertSameOrg(
        negotiationMsg.negotiation.organizationId,
        user.organizationId,
      );
      await assertFeatureForOrganization(user, "negotiations");
      return;
    }

    if (vendorDoc) {
      const vendor = await prisma.vendor.findUnique({
        where: { id: vendorDoc.vendorId },
        select: { id: true, organizationId: true },
      });
      if (vendor) {
        assertSameOrg(vendor.organizationId, user.organizationId);
        await assertFeatureForOrganization(user, "vendorPortal");
        return;
      }
    }

    if (procurementAttachment?.request) {
      assertSameOrg(procurementAttachment.request.organizationId, user.organizationId);
      return;
    }

    if (uploaderOwnsPath && !isLinkedResource) return;

    throw new AppError("Forbidden: file access denied", 403);
  }

  if (user.actorType === "VENDOR" && user.vendorId) {
    if (vendorDoc && vendorDoc.vendorId === user.vendorId) {
      await assertFeatureForOrganization(user, "vendorPortal");
      return;
    }

    if (rfqAttachment) {
      const rfq = await loadRfqForAccess(rfqAttachment.rfqId);
      if (
        rfq &&
        vendorCanAccessRfq(rfq, user.vendorId, user.organizationId)
      ) {
        await assertFeatureForOrganization(user, "rfq");
        return;
      }
    }

    // Own vendor files only — never competitor quotation/PO/negotiation attachments.
    if (
      quotationDoc?.quotation?.vendorId === user.vendorId &&
      quotationDoc.quotation.organizationId === user.organizationId
    ) {
      await assertFeatureForOrganization(user, "bidSubmission");
      return;
    }
    if (
      poDoc?.purchaseOrder?.vendorId === user.vendorId &&
      poDoc.purchaseOrder.organizationId === user.organizationId &&
      isVendorVisiblePoStatus(poDoc.purchaseOrder.status) &&
      isVendorVisiblePoDocument({
        documentType: poDoc.documentType,
        sendToVendor: poDoc.sendToVendor,
      })
    ) {
      await assertFeatureForOrganization(user, "purchaseOrders");
      return;
    }
    if (
      negotiationMsg?.negotiation?.vendorId === user.vendorId &&
      negotiationMsg.negotiation.organizationId === user.organizationId
    ) {
      await assertFeatureForOrganization(user, "negotiations");
      return;
    }

    if (uploaderOwnsPath && !isLinkedResource) return;

    throw new AppError("Forbidden: file access denied", 403);
  }

  throw new AppError("Forbidden: file access denied", 403);
}

export function assertUploadEntityForUser(
  entity: string,
  user: AuthRequest["user"],
): void {
  const buyerEntities = new Set(["rfq", "po", "negotiation", "procurement"]);
  const vendorEntities = new Set(["quotation", "vendor", "negotiation"]);

  if (user.actorType === "BUYER") {
    if (user.buyerPermission === "VIEWER") {
      throw new AppError("You have view-only access", 403);
    }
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
