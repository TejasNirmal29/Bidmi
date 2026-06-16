import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { assertBuyer, assertVendor } from "@/modules/shared/lib/guards.mts";
import { auditFire } from "@/modules/shared/lib/side-effects.mts";
import { vendorDocumentRepository } from "./repository.mts";
import type { AddVendorDocumentDtoType } from "./dto.mts";

function assertVendorDocumentAccess(
  vendorId: string,
  actor: JWTPayload,
): void {
  if (actor.actorType === "VENDOR") {
    assertVendor(actor);
    if (actor.vendorId !== vendorId) {
      throw new AppError("Forbidden: cannot access another vendor's documents", 403);
    }
    return;
  }

  assertBuyer(actor);
  if (actor.buyerPermission === "VIEWER") {
    throw new AppError("Forbidden: viewers cannot manage vendor documents", 403);
  }
}

class VendorDocumentService {
  async list(vendorId: string, actor: JWTPayload) {
    assertVendorDocumentAccess(vendorId, actor);
    return vendorDocumentRepository.listByVendor(vendorId);
  }

  async add(
    vendorId: string,
    dto: AddVendorDocumentDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendorDocumentAccess(vendorId, actor);

    const doc = await vendorDocumentRepository.create(vendorId, dto);

    auditFire({
      entityType: "VendorDocument",
      entityId: doc.id,
      action: "VENDOR_DOCUMENT_UPLOADED",
      performedByUserId: actor.sub,
      vendorId,
      description: `Uploaded ${dto.documentType}`,
      ipAddress: ip,
    });

    return doc;
  }

  async remove(vendorId: string, id: string, actor: JWTPayload, ip?: string) {
    assertVendorDocumentAccess(vendorId, actor);

    const existing = await vendorDocumentRepository.findById(id);
    if (!existing || existing.vendorId !== vendorId) {
      throw new AppError("Document not found", 404);
    }

    await vendorDocumentRepository.delete(id);

    auditFire({
      entityType: "VendorDocument",
      entityId: id,
      action: "VENDOR_DOCUMENT_DELETED",
      performedByUserId: actor.sub,
      vendorId,
      description: `Removed ${existing.documentType}`,
      ipAddress: ip,
    });

    return { id };
  }
}

export const vendorDocumentService = new VendorDocumentService();
