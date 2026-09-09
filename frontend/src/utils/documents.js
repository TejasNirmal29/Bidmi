import { store } from "@redux/store";

/**
 * Resolve stored /uploads/... paths to a browser-openable URL.
 * Does NOT append access tokens to the query string (Referer/history leak risk).
 * Use `fetchAuthenticatedUpload` for binary downloads that need Authorization.
 */
export function resolveUploadUrl(fileUrl) {
  if (!fileUrl) return null;
  const trimmed = String(fileUrl).trim();

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (!parsed.pathname.startsWith("/uploads/")) return null;
      const allowed = new Set();
      if (typeof window !== "undefined" && window.location?.origin) {
        allowed.add(window.location.origin);
      }
      const configured = (import.meta.env.VITE_BASE_URL ?? "").trim();
      if (configured) {
        const base = configured.replace(/\/api\/v1\/?$/, "");
        allowed.add(new URL(base).origin);
      }
      if (!allowed.has(parsed.origin)) return null;
      return trimmed;
    } catch {
      return null;
    }
  }

  const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  if (!path.startsWith("/uploads/")) return null;

  if (import.meta.env.DEV) {
    return path;
  }

  const configured = (import.meta.env.VITE_BASE_URL ?? "").trim().replace(/\/$/, "");
  if (!configured) {
    return path;
  }

  let base = configured;
  if (base.endsWith("/api/v1")) {
    base = base.slice(0, -"/api/v1".length);
  }
  return `${base}${path}`;
}

async function fetchUploadOnce(url, token, signal) {
  return fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    credentials: "include",
    signal,
  });
}

/** Fetch an upload with Bearer auth and return an object URL (caller should revoke). */
export async function fetchAuthenticatedUpload(fileUrl, { signal } = {}) {
  const url = resolveUploadUrl(fileUrl);
  if (!url) return null;
  let token = store.getState().auth?.accessToken;
  let res = await fetchUploadOnce(url, token, signal);
  if (res.status === 401) {
    try {
      const { refreshAccessToken } = await import("@services/https");
      token = await refreshAccessToken();
      res = await fetchUploadOnce(url, token, signal);
    } catch {
      try {
        const { logout } = await import("@redux/features/auth/slice");
        store.dispatch(logout());
      } catch {
        /* ignore */
      }
      throw new Error("Sign in again to open this file.");
    }
  }
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error("Sign in again to open this file.");
    }
    if (res.status === 403) {
      throw new Error("You do not have access to this file.");
    }
    if (res.status === 404) {
      throw new Error("This file was not found.");
    }
    throw new Error(`Could not load this file (${res.status}).`);
  }
  const blob = await res.blob();
  return {
    objectUrl: URL.createObjectURL(blob),
    filename: filenameFromContentDisposition(
      res.headers.get("Content-Disposition"),
    ),
  };
}

function filenameFromContentDisposition(header) {
  if (!header) return null;
  const utf = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf?.[1]) return decodeURIComponent(utf[1]);
  const plain = header.match(/filename="?([^";]+)"?/i);
  return plain?.[1] ?? null;
}

/** Open or download an authenticated /uploads file without putting JWT in the URL. */
export async function openAuthenticatedUpload(
  fileUrl,
  { download = false, filename } = {},
) {
  const result = await fetchAuthenticatedUpload(fileUrl);
  if (!result?.objectUrl) {
    throw new Error("This file is not available.");
  }
  const name = filename || result.filename || "download";
  const a = document.createElement("a");
  a.href = result.objectUrl;
  a.rel = "noopener noreferrer";
  if (download) {
    a.download = name;
  } else {
    a.target = "_blank";
  }
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(result.objectUrl), 60_000);
  return result.objectUrl;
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
    return {
      allTypes: [],
      requiredTypes: [],
      technicalTypes: [],
      commercialTypes: [],
      requiredTechnical: [],
      requiredCommercial: [],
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
  if (!reqs.length) return [];
  return reqs.map((r) => r.documentType);
}

export function buildDefaultVendorRequirements(
  vendorDocumentTypes = [],
  defaultVendorRequired = [],
) {
  return vendorDocumentTypes.map((documentType) => ({
    documentType: documentType.value ?? documentType,
    enabled: true,
    isRequired:
      defaultVendorRequired.includes(documentType.value ?? documentType),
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