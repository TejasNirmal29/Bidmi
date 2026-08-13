import { AppError } from "@/middlewares/error.middleware.mts";
import { DocumentRequirementAudience } from "@/constants/rfq-options.mts";

export type DocumentRequirementRow = {
  audience: string;
  documentType: string;
  isRequired: boolean;
  isTechnical?: boolean;
  sortOrder?: number;
  id?: string;
};

export type UploadedDocumentRow = {
  documentType: string;
  id?: string;
  displayName?: string;
  fileUrl?: string;
  uploadedAt?: Date | string | null;
  isTechnical?: boolean;
  replacedById?: string | null;
};

export function getActiveDocuments<T extends { replacedById?: string | null }>(
  documents: T[],
): T[] {
  return documents.filter((d) => !d.replacedById);
}

export function assertVendorDocumentTypeAllowed(
  documentType: string,
  requirements: DocumentRequirementRow[],
): void {
  const vendorReqs = requirements.filter(
    (r) => r.audience === DocumentRequirementAudience.VENDOR_SUBMISSION,
  );
  if (!vendorReqs.length) return;

  const allowed = vendorReqs.map((r) => r.documentType);
  if (!allowed.includes(documentType)) {
    throw new AppError(`Unknown document type "${documentType}"`, 400, {
      allowedTypes: allowed,
    });
  }
}

export function validateBuyerPackageDocuments(
  requirements: DocumentRequirementRow[],
  attachments: Array<{ documentType: string }>,
): string[] {
  const attachedTypes = new Set(attachments.map((a) => a.documentType));
  return requirements
    .filter(
      (r) =>
        r.audience === DocumentRequirementAudience.BUYER_PACKAGE && r.isRequired,
    )
    .filter((r) => !attachedTypes.has(r.documentType))
    .map((r) => r.documentType);
}

export function validateVendorSubmissionDocuments(
  requirements: DocumentRequirementRow[],
  documents: Array<{ documentType: string; replacedById?: string | null }>,
  requireTechnicalBid: boolean,
): string[] {
  const activeDocs = getActiveDocuments(documents);
  const uploadedTypes = new Set(activeDocs.map((d) => d.documentType));
  const missing = requirements
    .filter(
      (r) =>
        r.audience === DocumentRequirementAudience.VENDOR_SUBMISSION &&
        r.isRequired,
    )
    .filter((r) => !uploadedTypes.has(r.documentType))
    .map((r) => r.documentType);

  if (
    requireTechnicalBid &&
    !uploadedTypes.has("Technical Proposal") &&
    !missing.includes("Technical Proposal")
  ) {
    missing.push("Technical Proposal");
  }

  return missing;
}

export function buildDocumentChecklist(
  requirements: DocumentRequirementRow[],
  uploadedDocuments: UploadedDocumentRow[],
  audience: string,
) {
  const activeDocs = getActiveDocuments(uploadedDocuments);
  return requirements
    .filter((r) => r.audience === audience)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((req) => {
      const doc = activeDocs.find((d) => d.documentType === req.documentType);
      return {
        documentType: req.documentType,
        audience: req.audience,
        isRequired: req.isRequired,
        isTechnical: req.isTechnical ?? false,
        sortOrder: req.sortOrder ?? 0,
        uploaded: Boolean(doc?.fileUrl),
        document: doc ?? null,
      };
    });
}

export function resolveIsTechnicalForDocumentType(
  documentType: string,
  requirements: Array<{
    audience?: string;
    documentType?: string;
    isTechnical?: boolean;
  }>,
): boolean {
  const match = requirements.find(
    (r) =>
      r.audience === DocumentRequirementAudience.VENDOR_SUBMISSION &&
      r.documentType === documentType,
  );
  if (match) return Boolean(match.isTechnical);
  return /technical/i.test(documentType);
}
