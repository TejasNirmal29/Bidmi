import { store } from "@redux/store";
import {
  BUYER_REQUIRED_TYPES,
  VENDOR_COMMERCIAL_REQUIRED,
  VENDOR_COMMERCIAL_TYPES,
} from "@components/common/DocumentUploads";

/**
 * Resolve stored /uploads/... paths to a browser-openable URL.
 * Appends access_token for authenticated file downloads in production.
 */
export function resolveUploadUrl(fileUrl) {
  if (!fileUrl) return null;
  if (/^https?:\/\//i.test(fileUrl)) return fileUrl;

  const path = fileUrl.startsWith("/") ? fileUrl : `/${fileUrl}`;
  const token = store.getState().auth?.accessToken;
  const tokenQuery = token
    ? `${path.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(token)}`
    : "";

  if (import.meta.env.DEV) {
    return `${path}${tokenQuery}`;
  }

  const configured = (import.meta.env.VITE_BASE_URL ?? "").trim().replace(/\/$/, "");
  if (!configured) {
    return `${path}${tokenQuery}`;
  }

  let base = configured;
  if (base.endsWith("/api/v1")) {
    base = base.slice(0, -"/api/v1".length);
  }
  return `${base}${path}${tokenQuery}`;
}
export function formatFileSize(bytes) {
  if (bytes == null || Number.isNaN(Number(bytes))) return "—";
  const n = Number(bytes);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function fileTypeLabel(mimeType, displayName = "") {
  const mime = String(mimeType ?? "").toLowerCase();
  if (mime.includes("pdf")) return "PDF";
  if (mime.includes("png")) return "PNG";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "JPG";
  if (mime.includes("webp")) return "WEBP";
  if (mime.includes("word")) return "DOC";
  if (mime.includes("sheet") || mime.includes("excel")) return "XLS";
  if (mime.includes("zip")) return "ZIP";
  const ext = displayName.split(".").pop();
  return ext ? ext.toUpperCase() : "FILE";
}

export function normalizeDocument(doc, extras = {}) {
  if (!doc) return null;
  return {
    id: doc.id ?? `${doc.fileUrl}-${doc.displayName}`,
    documentType: doc.documentType ?? doc.type ?? "Document",
    displayName: doc.displayName ?? doc.name ?? "Untitled",
    fileUrl: doc.fileUrl,
    fileSizeBytes: doc.fileSizeBytes ?? doc.size ?? null,
    mimeType: doc.mimeType ?? null,
    uploadedAt: doc.uploadedAt ?? null,
    isTechnical: Boolean(doc.isTechnical),
    sendToVendor: Boolean(doc.sendToVendor),
    ...extras,
  };
}

const UNSEALED_STATUSES = new Set([
  "CLOSED",
  "EVALUATION",
  "NEGOTIATION",
  "FINAL_EVALUATION",
  "AWARD_RECOMMENDATION",
  "RE_EVALUATION",
  "AWARDED",
  "CONTRACTING",
  "COMPLETED",
]);

export function commercialEnvelopeUnsealed(rfq) {
  if (!rfq?.requireTechnicalBid) return true;
  if (UNSEALED_STATUSES.has(String(rfq?.status ?? ""))) return true;
  return Boolean(rfq?.commercialUnsealedAt);
}

export function resolveVendorDocumentConfig(rfq) {
  const reqs =
    rfq?.documentRequirements?.filter(
      (r) => r.audience === "VENDOR_SUBMISSION",
    ) ?? [];

  if (!reqs.length) {
    const requiredCommercial = [...VENDOR_COMMERCIAL_REQUIRED];
    const requiredTechnical = rfq?.requireTechnicalBid
      ? ["Technical Proposal"]
      : [];
    return {
      allTypes: [...VENDOR_COMMERCIAL_TYPES],
      requiredTypes: [...requiredCommercial, ...requiredTechnical],
      technicalTypes: ["Technical Proposal"],
      commercialTypes: VENDOR_COMMERCIAL_TYPES.filter(
        (t) => t !== "Technical Proposal",
      ),
      requiredTechnical: requiredTechnical,
      requiredCommercial: requiredCommercial,
    };
  }

  const technicalTypes = reqs
    .filter((r) => r.isTechnical)
    .map((r) => r.documentType);
  const commercialTypes = reqs
    .filter((r) => !r.isTechnical)
    .map((r) => r.documentType);

  return {
    allTypes: reqs.map((r) => r.documentType),
    requiredTypes: reqs.filter((r) => r.isRequired).map((r) => r.documentType),
    technicalTypes,
    commercialTypes,
    requiredTechnical: reqs
      .filter((r) => r.isTechnical && r.isRequired)
      .map((r) => r.documentType),
    requiredCommercial: reqs
      .filter((r) => !r.isTechnical && r.isRequired)
      .map((r) => r.documentType),
  };
}

export function resolveBuyerRequiredTypes(rfq) {
  const reqs =
    rfq?.documentRequirements?.filter(
      (r) => r.audience === "BUYER_PACKAGE" && r.isRequired,
    ) ?? [];
  if (!reqs.length) return [...BUYER_REQUIRED_TYPES];
  return reqs.map((r) => r.documentType);
}

export function buildDefaultVendorRequirements(
  vendorDocumentTypes = [],
  requireTechnicalBid = false,
  defaultVendorRequired = [],
) {
  return vendorDocumentTypes.map((documentType) => ({
    documentType: documentType.value ?? documentType,
    enabled: true,
    isRequired:
      defaultVendorRequired.includes(documentType.value ?? documentType) ||
      (requireTechnicalBid &&
        (documentType.value ?? documentType) === "Technical Proposal"),
    isTechnical: (documentType.value ?? documentType) === "Technical Proposal",
  }));
}

export function buildDocumentRequirementsPayload(
  buyerDocTypes,
  buyerRequiredTypes,
  vendorRequirements = [],
) {
  const buyer = buyerDocTypes.map((documentType, index) => ({
    documentType,
    audience: "BUYER_PACKAGE",
    isRequired: buyerRequiredTypes.includes(documentType),
    isTechnical: false,
    sortOrder: index,
  }));

  const vendor = vendorRequirements
    .filter((row) => row.enabled !== false)
    .map((row, index) => ({
      documentType: row.documentType,
      audience: "VENDOR_SUBMISSION",
      isRequired: Boolean(row.isRequired),
      isTechnical: Boolean(row.isTechnical),
      sortOrder: index,
    }));

  return [...buyer, ...vendor];
}

/** Checklist of vendor submission docs configured on the RFQ (with upload status). */
export function getVendorSubmissionChecklist(rfq, commercialDocs = []) {
  const config = resolveVendorDocumentConfig(rfq);
  const uploadedTypes = new Set(
    commercialDocs
      .filter((entry) =>
        (entry.files ?? []).some(
          (file) => file.fileUrl && !file.error && !file.uploading,
        ),
      )
      .map((entry) => entry.type),
  );

  const reqs =
    rfq?.documentRequirements?.filter(
      (r) => r.audience === "VENDOR_SUBMISSION",
    ) ?? [];

  const rows = (reqs.length
    ? reqs
    : config.allTypes.map((documentType) => ({
        documentType,
        isRequired: config.requiredTypes.includes(documentType),
        isTechnical: config.technicalTypes.includes(documentType),
        sortOrder: 0,
      }))
  )
    .slice()
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((row) => ({
      documentType: row.documentType,
      isRequired: Boolean(row.isRequired),
      isTechnical: Boolean(row.isTechnical),
      uploaded: uploadedTypes.has(row.documentType),
    }));

  const requiredMissing = rows
    .filter((row) => row.isRequired && !row.uploaded)
    .map((row) => row.documentType);

  return {
    rows,
    requiredMissing,
    requiredTypes: config.requiredTypes,
  };
}

function filterQuoteDocumentsForViewer(documents, rfq, options) {
  const { vendorId = null, quotationsUnsealed = true } = options;
  if (vendorId) return documents;
  if (quotationsUnsealed && commercialEnvelopeUnsealed(rfq)) return documents;
  return documents.filter(
    (doc) =>
      doc.isTechnical === true || /technical/i.test(doc.documentType ?? ""),
  );
}

/** Build document sections for RFQ detail pages. */
export function buildRfqDocumentSections(rfq, options = {}) {
  const {
    quotationsUnsealed = true,
    vendorId = null,
  } = options;
  const sections = [];

  const rfqDocs = (rfq?.attachments ?? []).map((doc) =>
    normalizeDocument(doc, { source: "RFQ" }),
  );
  if (rfqDocs.length) {
    sections.push({
      key: "rfq",
      title: "RFQ package",
      description: "Documents uploaded by the buyer with this RFQ.",
      documents: rfqDocs,
    });
  }

  const quotes = rfq?.quotations ?? [];
  const quoteDocs = [];
  for (const quote of quotes) {
    if (vendorId && quote.vendorId !== vendorId) continue;
    const vendorName = quote.vendor?.tradingName ?? quote.vendorId;
    const visibleDocs = filterQuoteDocumentsForViewer(
      quote.documents ?? [],
      rfq,
      { vendorId, quotationsUnsealed },
    );
    for (const doc of visibleDocs) {
      quoteDocs.push(
        normalizeDocument(doc, {
          source: "Quotation",
          vendorId: quote.vendorId,
          vendorName,
          quotationCode: quote.quotationCode,
          quotationStatus: quote.status,
        }),
      );
    }
  }

  const commercialSealed =
    !vendorId &&
    rfq?.requireTechnicalBid &&
    !commercialEnvelopeUnsealed(rfq);
  const pricingSealed = !vendorId && !quotationsUnsealed;

  if (quoteDocs.length || (!vendorId && quotes.some((q) => q.documents?.length))) {
    sections.push({
      key: "quotations",
      title: vendorId ? "Your quotation documents" : "Vendor quote documents",
      description: vendorId
        ? "Technical and commercial files attached to your bid."
        : commercialSealed
          ? "Technical documents visible during open bidding. Commercial envelope unseals when bidding closes."
          : "Files vendors attached to their quotations.",
      documents: pricingSealed && !commercialSealed ? [] : quoteDocs,
      sealed: pricingSealed || commercialSealed,
      sealedCount: quoteDocs.length,
    });
  }

  const poDocs = [];
  for (const po of rfq?.purchaseOrders ?? []) {
    if (vendorId && po.vendorId !== vendorId) continue;
    if (vendorId && !["ISSUED", "ACKNOWLEDGED", "DELIVERED"].includes(po.status)) {
      continue;
    }
    const vendorName = po.vendor?.tradingName ?? po.vendorId;
    for (const doc of po.documents ?? []) {
      if (
        vendorId &&
        doc.documentType !== "Generated PO" &&
        doc.documentType !== "Original PO" &&
        doc.documentType !== "PO Copy" &&
        !doc.sendToVendor
      ) {
        continue;
      }
      poDocs.push(
        normalizeDocument(doc, {
          source: "Purchase Order",
          vendorName,
          poCode: po.poCode,
        }),
      );
    }
  }
  if (poDocs.length) {
    sections.push({
      key: "po",
      title: "Purchase order documents",
      description: "Issued PO attachments.",
      documents: poDocs,
    });
  }

  return sections;
}

export function flattenDocuments(sections = []) {
  return sections.flatMap((section) =>
    (section.documents ?? []).map((doc) => ({
      ...doc,
      sectionTitle: section.title,
    })),
  );
}
