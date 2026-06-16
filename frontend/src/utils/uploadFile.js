/**
 * src/utils/uploadFile.js
 *
 * FILE UPLOAD UTILITY
 * ─────────────────────────────────────────────────────────────────
 * Uploads files to POST /api/v1/upload?entity=<type> via multipart/form-data.
 *
 * Usage:
 *   import { uploadFiles } from "@utils/uploadFile";
 *   const result = await uploadFiles(fileList, "rfq", onProgress);
 *   // result.urls → ["/uploads/rfq/2026/06/14/10/rfq-xxx.pdf"]
 *
 * Returns { success, urls, url } where:
 *   - url  = first file URL (convenience)
 *   - urls = all file URLs
 * ─────────────────────────────────────────────────────────────────
 */

import https from "@services/https";

const MAX_FILE_SIZE_MB = 10;
const ALLOWED_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/zip",
  "application/x-zip-compressed",
]);

/**
 * Validate a single file before upload.
 * @param {File} file
 * @throws {Error} with descriptive message
 */
export function validateFile(file) {
  if (!ALLOWED_MIME.has(file.type)) {
    throw new Error(
      `"${file.name}" is not an allowed type. Use PDF, images, Word, Excel, or ZIP.`,
    );
  }
  if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
    throw new Error(
      `"${file.name}" exceeds the ${MAX_FILE_SIZE_MB} MB size limit.`,
    );
  }
}

/**
 * Upload one or more files to the upload endpoint.
 *
 * @param {FileList|File[]} files       Files to upload
 * @param {string}          entity      Entity type: "rfq" | "quotation" | "vendor" | "po" | "negotiation"
 * @param {function}        [onProgress]  Optional callback: (percent: number) => void
 * @returns {Promise<{ success: boolean, urls: string[], url: string|null }>}
 */
export async function uploadFiles(files, entity, onProgress) {
  const fileArray = Array.from(files);

  // Validate all files first
  for (const f of fileArray) {
    validateFile(f);
  }

  const formData = new FormData();
  for (const f of fileArray) {
    formData.append("files", f);
  }

  const response = await https.post("/upload", formData, {
    params: { entity },
    onUploadProgress: (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    },
  });

  const url = response.url ?? response.urls?.[0] ?? null;
  return {
    success: true,
    urls: response.urls ?? [],
    url,
    fileUrl: url,
  };
}

/**
 * Helper: map a file to the attachment metadata shape expected by
 * the CreateRfqDto.attachments array.
 *
 * @param {File}    file
 * @param {string}  fileUrl     URL returned by uploadFiles()
 * @param {string}  documentType  e.g. "Technical Specifications"
 * @returns {{ fileUrl, displayName, documentType, mimeType, fileSizeBytes }}
 */
export function toAttachmentPayload(file, fileUrl, documentType) {
  return {
    fileUrl,
    displayName: file.name,
    documentType,
    mimeType: file.type || undefined,
    fileSizeBytes: file.size || undefined,
  };
}

export const ACCEPTED_EXTENSIONS =
  ".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.zip";
export const MAX_FILES = 10;
