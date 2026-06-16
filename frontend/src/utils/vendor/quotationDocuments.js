import https from "@services/https";

export function quotationDocumentsToUploadValue(documents = []) {
  const byType = new Map();
  for (const doc of documents) {
    const type = doc.documentType ?? "Other";
    if (!byType.has(type)) {
      byType.set(type, { type, files: [] });
    }
    byType.get(type).files.push({
      serverId: doc.id,
      name: doc.displayName ?? doc.fileUrl?.split("/").pop() ?? "Document",
      size: doc.fileSizeBytes ?? 0,
      fileUrl: doc.fileUrl,
      mimeType: doc.mimeType,
      uploading: false,
    });
  }
  return [...byType.values()];
}

/** Keep local uploads that are not yet linked on the quotation after refetch. */
export function mergeQuotationDocumentState(
  previous = [],
  serverDocuments = [],
) {
  const fromServer = quotationDocumentsToUploadValue(serverDocuments);
  const serverUrls = new Set(
    fromServer.flatMap((entry) =>
      (entry.files ?? []).map((file) => file.fileUrl).filter(Boolean),
    ),
  );

  const pendingByType = new Map();
  for (const entry of previous) {
    const pendingFiles = (entry.files ?? []).filter(
      (file) =>
        file.fileUrl &&
        !file.serverId &&
        !file.uploading &&
        !file.error &&
        !serverUrls.has(file.fileUrl),
    );
    if (pendingFiles.length) {
      pendingByType.set(entry.type, pendingFiles);
    }
  }

  const merged = new Map(fromServer.map((entry) => [entry.type, entry]));
  for (const [type, files] of pendingByType) {
    const existing = merged.get(type) ?? { type, files: [] };
    merged.set(type, {
      type,
      files: [...existing.files, ...files],
    });
  }

  return [...merged.values()];
}

export function collectPendingQuotationDocuments(commercialDocs = []) {
  const pending = [];
  for (const entry of commercialDocs) {
    for (const file of entry.files ?? []) {
      if (!file.fileUrl || file.serverId || file.uploading || file.error) continue;
      pending.push({
        documentType: entry.type,
        displayName: file.name,
        fileUrl: file.fileUrl,
        mimeType: file.mimeType,
        fileSizeBytes: file.size || undefined,
        isTechnical: /technical/i.test(entry.type),
      });
    }
  }
  return pending;
}

/**
 * Register document metadata after files were uploaded via POST /upload.
 * Sends JSON { documentType, displayName, fileUrl, ... } — NOT multipart.
 */
export async function registerQuotationDocumentMetadata(rfqId, doc, addDocument) {
  return addDocument({ rfqId, ...doc });
}

/**
 * Upload a file directly to POST /bid/rfqs/:rfqId/quotations/documents
 * using multipart field name "documents" (matches backend multer config).
 */
export async function uploadQuotationDocumentFile(
  rfqId,
  file,
  { documentType, displayName, isTechnical = false },
  onProgress,
) {
  const formData = new FormData();
  formData.append("documents", file);
  formData.append("documentType", documentType);
  formData.append("displayName", displayName ?? file.name);
  formData.append("isTechnical", String(Boolean(isTechnical)));

  return https.post(`/bid/rfqs/${rfqId}/quotations/documents`, formData, {
    onUploadProgress: (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    },
  });
}

export async function syncQuotationDocuments({
  rfqId,
  commercialDocs,
  existingDocuments = [],
  addDocument,
}) {
  const existingUrls = new Set(
    (existingDocuments ?? []).map((doc) => doc.fileUrl).filter(Boolean),
  );
  const pending = collectPendingQuotationDocuments(commercialDocs).filter(
    (doc) => !existingUrls.has(doc.fileUrl),
  );

  for (const doc of pending) {
    if (!doc.fileUrl) continue;
    await registerQuotationDocumentMetadata(rfqId, doc, addDocument);
  }

  return pending.length;
}
