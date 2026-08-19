/**
 * src/components/common/DocumentUploads.jsx
 *
 * Multi-document-type upload component with drag-and-drop, per-type file
 * management, progress tracking, and required-document validation.
 *
 * Each document type row has its own upload zone. Files are uploaded to
 * POST /api/v1/upload?entity=rfq immediately on selection. The returned URLs
 * are stored in the component's value array so the parent can pass them
 * to the create-RFQ payload.
 *
 * Props:
 *   value            — Array<{ type, files: Array<{ name, size, fileUrl, uploading, progress }> }>
 *   onChange          — (newValue) => void
 *   strictDocTypes      — when true, only render docTypes rows (ignore other types in value)
 *   allowCustomTypes    — show "Add custom document type" row (default true)
 *   requiredDocTypes  — string[]  (subset that must have ≥1 file)
 *   showRequiredToggle — boolean
 *   label             — string
 */

import React, { useRef, useState, useCallback, useEffect } from "react";
import useUpload from "@hooks/useUpload";
import { ACCEPTED_EXTENSIONS, MAX_FILES } from "@utils/uploadFile";
import { BRAND } from "@constants/buyer";
import { confirmDeleteSoft } from "@utils/confirmDelete";

const T = {
  brand: BRAND,
  brandLight: `${BRAND}14`,
  brandMid: BRAND,
  success: "#0f7b55",
  successLight: "#e6f5ef",
  danger: "#c0392b",
  dangerLight: "#fdf0ee",
  warning: "#b45309",
  ink: "#111827",
  inkSub: "#6b7280",
  inkHint: "#9ca3af",
  border: "#e5e7eb",
  surfaceBase: "#ffffff",
  surfaceL: "#f9fafb",
  surfaceM: "#f3f4f6",
  radius: "10px",
  radiusSm: "6px",
};

// ─── Built-in document type presets ─────────────────────────────
export const BUYER_DOC_TYPES = [
  "BOQ (Bill of Quantities)",
  "Technical Specifications",
  "Scope of Work",
  "Terms & Conditions",
  "NDA",
  "Drawing / Blueprint",
  "Evaluation Criteria",
  "Addendum / Corrigendum",
  "Meeting Minutes",
  "Award Letter",
  "PO Copy",
];

export const BUYER_REQUIRED_TYPES = [
  "BOQ (Bill of Quantities)",
  "Technical Specifications",
];

export const VENDOR_COMMERCIAL_TYPES = [
  "Commercial Proposal",
  "Technical Proposal",
  "Compliance Certificate",
  "Company Profile",
  "Product Brochure",
  "Price Breakdown",
  "Other",
];

export const VENDOR_COMMERCIAL_REQUIRED = [
  "Commercial Proposal",
  "Compliance Certificate",
];

// ─── Allowed MIME types (must match backend) ────────────────────
const ALLOWED_TYPES = new Set([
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

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function fileAlreadyUploaded(value, file, { type, singleFilePerType }) {
  const entry = value.find((d) => d.type === type);
  if (
    singleFilePerType &&
    entry?.files?.some((f) => f.fileUrl && !f.error && !f.uploading)
  ) {
    return { reason: "replace", type };
  }

  for (const row of value) {
    for (const existing of row.files ?? []) {
      if (
        !existing.fileUrl ||
        existing.uploading ||
        existing.error ||
        existing.name !== file.name ||
        existing.size !== file.size
      ) {
        continue;
      }
      if (row.type === type) {
        return { reason: "duplicate", type: row.type };
      }
      return { reason: "crossType", type: row.type };
    }
  }
  return null;
}

// ─── Validation helper ──────────────────────────────────────────
export function validateDocuments(
  value = [],
  requiredTypes = [],
  { requireLinked = false } = {},
) {
  const missing = requiredTypes.filter((type) => {
    const entry = value.find((d) => d.type === type);
    return !entry?.files?.some((file) => {
      if (!file.fileUrl || file.uploading || file.error) return false;
      if (requireLinked && !file.serverId) return false;
      return true;
    });
  });
  return { valid: missing.length === 0, missing };
}

// ─── File icon by extension ─────────────────────────────────────
function FileIcon({ name }) {
  const ext = (name || "").split(".").pop().toLowerCase();
  const map = {
    pdf: { color: "#e53e3e", label: "PDF" },
    doc: { color: "#2b6cb0", label: "DOC" },
    docx: { color: "#2b6cb0", label: "DOC" },
    xls: { color: "#276749", label: "XLS" },
    xlsx: { color: "#276749", label: "XLS" },
    png: { color: "#d69e2e", label: "IMG" },
    jpg: { color: "#d69e2e", label: "IMG" },
    jpeg: { color: "#d69e2e", label: "IMG" },
    webp: { color: "#d69e2e", label: "IMG" },
    txt: { color: "#718096", label: "TXT" },
  };
  const info = map[ext] || {
    color: "#718096",
    label: ext.toUpperCase().slice(0, 3) || "FILE",
  };
  return (
    <div
      style={{
        width: 36,
        height: 36,
        borderRadius: T.radiusSm,
        background: info.color + "18",
        border: `1.5px solid ${info.color}40`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontWeight: 700,
        color: info.color,
        flexShrink: 0,
        letterSpacing: "0.5px",
      }}
    >
      {info.label}
    </div>
  );
}

// ─── Upload zone per document type ──────────────────────────────
function TypeUploadZone({ onFiles }) {
  const inputRef = useRef();
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) onFiles(e.dataTransfer.files);
  };

  return (
    <div
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      style={{
        border: `2px dashed ${dragging ? T.brandMid : T.border}`,
        borderRadius: T.radiusSm,
        padding: "10px 14px",
        cursor: "pointer",
        background: dragging ? T.brandLight : T.surfaceL,
        display: "flex",
        alignItems: "center",
        gap: 8,
        transition: "all 0.15s",
      }}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke={dragging ? T.brand : T.inkSub}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" />
      </svg>
      <span style={{ color: dragging ? T.brand : T.inkSub }}>
        Drop files or{" "}
        <span style={{ color: T.brand, fontWeight: 600 }}>browse</span>
        <span style={{ color: T.inkHint }}>
          {" "}
          · PDF, DOC, DOCX, XLS, XLSX, PNG, JPG · max 10 MB
        </span>
      </span>
      <input
        ref={inputRef}
        type="file"
        multiple
        style={{ display: "none" }}
        accept={ACCEPTED_EXTENSIONS}
        onChange={(e) => {
          if (e.target.files?.length) onFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

// ─── Main component ─────────────────────────────────────────────
export default function DocumentUploads({
  value = [],
  onChange,
  docTypes = [],
  requiredDocTypes = [],
  showRequiredToggle = true,
  strictDocTypes = false,
  allowCustomTypes = true,
  hideHeader = false,
  singleFilePerType = false,
  preventDuplicates = false,
  onUploadComplete,
  onReplaceComplete,
  label = "Documents",
  entity = "rfq",
  onFileRemove,
  onRemoveType,
  onToggleRequired,
}) {
  const [customLabel, setCustomLabel] = useState("");
  const [showRequiredOnly, setShowRequiredOnly] = useState(false);
  const [uploadErrors, setUploadErrors] = useState({});
  const { upload, uploading } = useUpload(entity);
  const safeValue = Array.isArray(value) ? value : [];
  const valueRef = useRef(value);

  useEffect(() => {
    valueRef.current = safeValue;
  }, [safeValue]);

  // Collect custom types from value that aren't in docTypes (skip when envelopes are split)
  const customTypes = strictDocTypes
    ? []
    : safeValue
        .map((d) => d.type)
        .filter((t) => !docTypes.includes(t));
  const allTypes = [...docTypes, ...customTypes];

  const getEntry = (docs, type) =>
    (Array.isArray(docs) ? docs : []).find((d) => d.type === type) || {
      type,
      files: [],
    };

  const updateEntry = useCallback(
    (type, files) => {
      onChange((prev = []) => {
        const existing = (Array.isArray(prev) ? prev : []).filter(
          (d) => d.type !== type,
        );
        return [...existing, { type, files }];
      });
    },
    [onChange],
  );

  const handleFiles = useCallback(
    async (type, fileList) => {
      const filesArray = Array.from(fileList);

      // Validate
      const validFiles = [];
      for (const f of filesArray) {
        if (!ALLOWED_TYPES.has(f.type)) {
          setUploadErrors((prev) => ({
            ...prev,
            [type]: `${f.name}: unsupported file type`,
          }));
          return;
        }
        if (f.size > 10 * 1024 * 1024) {
          setUploadErrors((prev) => ({
            ...prev,
            [type]: `${f.name}: exceeds 10 MB limit`,
          }));
          return;
        }
        validFiles.push(f);
      }
      setUploadErrors((prev) => {
        const e = { ...prev };
        delete e[type];
        return e;
      });

      if (!validFiles.length) return;

      if (preventDuplicates || singleFilePerType) {
        for (const f of validFiles) {
          const conflict = fileAlreadyUploaded(valueRef.current, f, {
            type,
            singleFilePerType,
          });
          if (conflict?.reason === "replace") {
            if (!onReplaceComplete) {
              setUploadErrors((prev) => ({
                ...prev,
                [type]: `Remove the existing file before uploading a replacement.`,
              }));
              return;
            }

            const existingFile = getEntry(valueRef.current, type).files?.find(
              (file) =>
                file.fileUrl && file.serverId && !file.error && !file.uploading,
            );
            if (!existingFile?.serverId) {
              setUploadErrors((prev) => ({
                ...prev,
                [type]: `Remove the existing file before uploading a replacement.`,
              }));
              return;
            }

            const replaceFile = validFiles[0];
            if (!replaceFile) return;

            updateEntry(
              type,
              getEntry(valueRef.current, type).files.map((file) =>
                file.serverId === existingFile.serverId
                  ? { ...file, uploading: true, progress: 0, error: undefined }
                  : file,
              ),
            );

            try {
              const result = await upload([replaceFile]);
              const fileUrl = result.urls?.[0];
              if (!fileUrl) throw new Error("Upload failed");

              const linked = await onReplaceComplete({
                type,
                name: replaceFile.name,
                fileUrl,
                mimeType: replaceFile.type,
                size: replaceFile.size,
                docId: existingFile.serverId,
              });

              onChange((prev = []) =>
                prev.map((doc) => {
                  if (doc.type !== type) return doc;
                  return {
                    ...doc,
                    files: (doc.files ?? []).map((file) =>
                      file.serverId === existingFile.serverId
                        ? {
                            serverId: linked?.id ?? existingFile.serverId,
                            name: replaceFile.name,
                            size: replaceFile.size,
                            mimeType: replaceFile.type,
                            fileUrl,
                            uploading: false,
                            progress: 100,
                            error: linked?.id ? undefined : "Could not replace document",
                          }
                        : file,
                    ),
                  };
                }),
              );
            } catch (err) {
              onChange((prev = []) =>
                prev.map((doc) => {
                  if (doc.type !== type) return doc;
                  return {
                    ...doc,
                    files: (doc.files ?? []).map((file) =>
                      file.serverId === existingFile.serverId
                        ? {
                            ...file,
                            uploading: false,
                            error: err?.messages?.[0] ?? "Replace failed",
                          }
                        : file,
                    ),
                  };
                }),
              );
              setUploadErrors((prev) => ({
                ...prev,
                [type]: err?.messages?.[0] ?? "Replace failed",
              }));
            }
            return;
          }
          if (conflict?.reason === "duplicate") {
            setUploadErrors((prev) => ({
              ...prev,
              [type]: `${f.name} is already uploaded for this document type.`,
            }));
            return;
          }
          if (conflict?.reason === "crossType") {
            setUploadErrors((prev) => ({
              ...prev,
              [type]: `${f.name} is already uploaded under "${conflict.type}".`,
            }));
            return;
          }
        }
      }

      const uploadBatchId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

      // Add placeholder entries with uploading state
      const placeholders = validFiles.map((f) => ({
        clientId: `${uploadBatchId}-${f.name}-${f.size}`,
        name: f.name,
        size: f.size,
        mimeType: f.type,
        fileUrl: null,
        uploading: true,
        progress: 0,
      }));

      updateEntry(type, [
        ...getEntry(valueRef.current, type).files,
        ...placeholders,
      ]);

      // Upload
      try {
        const result = await upload(validFiles);
        const urls = result.urls || [];

        let linkedDocs = [];
        if (onUploadComplete) {
          const linkResults = await Promise.allSettled(
            validFiles.map(async (f, index) => {
              const fileUrl = urls[index];
              if (!fileUrl) {
                throw new Error("Upload failed");
              }
              return onUploadComplete({
                type,
                name: f.name,
                size: f.size,
                mimeType: f.type,
                fileUrl,
              });
            }),
          );
          linkedDocs = linkResults.map((result) =>
            result.status === "fulfilled" ? result.value : null,
          );
        }

        onChange((prev = []) => {
          const next = prev.map((doc) => {
            if (doc.type !== type) return doc;

            const files = (doc.files || []).map((file) => {
              const placeholderIndex = placeholders.findIndex(
                (placeholder) => placeholder.clientId === file.clientId,
              );

              if (placeholderIndex === -1) return file;

              const fileUrl = urls[placeholderIndex] ?? null;
              const linked = linkedDocs[placeholderIndex];
              const linkFailed =
                onUploadComplete && fileUrl && (!linked || !linked.id);

              return {
                ...file,
                fileUrl,
                uploading: false,
                progress: 100,
                serverId: linked?.id ?? file.serverId,
                error: !fileUrl
                  ? "Upload failed"
                  : linkFailed
                    ? "Could not attach to quotation"
                    : undefined,
              };
            });

            return { ...doc, files };
          });

          return next;
        });
      } catch (err) {
        // Mark placeholders as failed
        onChange((prev = []) =>
          prev.map((doc) => {
            if (doc.type !== type) return doc;
            return {
              ...doc,
              files: (doc.files || []).map((file) => {
                if (!file.uploading) return file;
                const isPlaceholder = placeholders.some(
                  (placeholder) => placeholder.clientId === file.clientId,
                );
                if (!isPlaceholder) return file;
                return {
                  ...file,
                  uploading: false,
                  error: err?.messages?.[0] ?? "Upload failed",
                };
              }),
            };
          }),
        );
        setUploadErrors((prev) => ({
          ...prev,
          [type]: err?.messages?.[0] ?? "Upload failed",
        }));
      }
    },
    [upload, onChange, updateEntry, valueRef, onUploadComplete, onReplaceComplete, preventDuplicates, singleFilePerType],
  );

  const removeFile = useCallback(
    async (type, idx) => {
      const entry = getEntry(valueRef.current, type);
      const file = entry.files?.[idx];
      const ok = await confirmDeleteSoft({
        title: "Remove this file?",
        content: `Delete “${file?.name || "file"}”?`,
        okText: "Remove",
      });
      if (!ok) return;
      if (file?.serverId && onFileRemove) {
        try {
          await onFileRemove(file, type);
        } catch {
          return;
        }
      }
      const files = (entry.files || []).filter((_, i) => i !== idx);
      updateEntry(type, files);
    },
    [updateEntry, valueRef, onFileRemove],
  );

  const addCustom = () => {
    const newType = customLabel.trim();
    if (
      !newType ||
      safeValue.find((d) => d.type === newType) ||
      allTypes.includes(newType)
    )
      return;
    onChange([...safeValue, { type: newType, files: [] }]);
    setCustomLabel("");
  };

  const handleRemoveType = (type) => {
    if (typeof onRemoveType === "function") {
      onRemoveType(type);
    }
  };

  const types = showRequiredOnly
    ? allTypes.filter((t) => requiredDocTypes.includes(t))
    : allTypes;

  const { missing } = validateDocuments(safeValue, requiredDocTypes);

  const hasUploadedFile = (files = []) =>
    files.some((f) => f.fileUrl && !f.uploading && !f.error);

  return (
    <div>
      {/* Header */}
      {!hideHeader && (
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 14,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontWeight: 600, color: T.ink }}>
            {label}
          </span>
          {requiredDocTypes.length > 0 && (
            <span
              style={{
                padding: "2px 8px",
                borderRadius: 20,
                background: missing.length > 0 ? T.dangerLight : T.successLight,
                color: missing.length > 0 ? T.danger : T.success,
                fontWeight: 600,
              }}
            >
              {missing.length > 0
                ? `${missing.length} required missing`
                : "All required uploaded"}
            </span>
          )}
        </div>
        {showRequiredToggle && requiredDocTypes.length > 0 && (
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              cursor: "pointer",
              color: T.inkSub,
            }}
          >
            <div
              onClick={() => setShowRequiredOnly((v) => !v)}
              style={{
                width: 36,
                height: 20,
                borderRadius: 10,
                background: showRequiredOnly ? T.brand : T.border,
                position: "relative",
                transition: "background .2s",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: "50%",
                  background: "#fff",
                  position: "absolute",
                  top: 3,
                  left: showRequiredOnly ? 19 : 3,
                  transition: "left .2s",
                  boxShadow: "0 1px 3px rgba(0,0,0,.2)",
                }}
              />
            </div>
            Required only
          </label>
        )}
      </div>
      )}

      {/* Missing required alert */}
      {!hideHeader && missing.length > 0 && (
        <div
          style={{
            background: T.dangerLight,
            border: `1px solid ${T.danger}30`,
            borderRadius: T.radiusSm,
            padding: "8px 12px",
            color: T.danger,
            marginBottom: 12,
            display: "flex",
            gap: 8,
            alignItems: "flex-start",
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ flexShrink: 0, marginTop: 1 }}
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>
            Required: <strong>{missing.join(", ")}</strong>
          </span>
        </div>
      )}

      {/* Document type rows */}
      <div style={{ display: "grid", gap: 8 }}>
        {types.map((type) => {
          const entry = getEntry(safeValue, type);
          const files = entry.files || [];
          const isRequired = requiredDocTypes.includes(type);
          const isMissing = isRequired && !hasUploadedFile(files);
          const hasUploading = files.some((f) => f.uploading);

          return (
            <div
              key={type}
              style={{
                background: T.surfaceBase,
                border: `1px solid ${isMissing ? T.danger + "50" : T.border}`,
                borderRadius: T.radius,
                overflow: "hidden",
                transition: "border-color 0.2s",
              }}
            >
              {/* Type header */}
              <div
                style={{
                  padding: "10px 14px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  background: isMissing
                    ? T.dangerLight
                    : files.length > 0
                      ? T.successLight
                      : T.surfaceL,
                  borderBottom:
                    files.length > 0 ? `1px solid ${T.border}` : "none",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {isRequired && (
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: "50%",
                        background: T.danger,
                        display: "inline-block",
                        flexShrink: 0,
                      }}
                      title="Required"
                    />
                  )}
                  <span style={{ fontWeight: 600, color: T.ink }}>
                    {type}
                    {isRequired ? (
                      <span style={{ color: T.danger, marginLeft: 2 }}>*</span>
                    ) : null}
                  </span>
                  {isRequired && !onToggleRequired && (
                    <span
                      style={{
                        color: isMissing ? T.danger : T.success,
                        fontWeight: 600,
                      }}
                    >
                      {isMissing ? "REQUIRED" : "✓"}
                    </span>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {typeof onToggleRequired === "function" && (
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        cursor: "pointer",
                        color: T.inkSub,
                        fontWeight: 500,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isRequired}
                        onChange={(e) => onToggleRequired(type, e.target.checked)}
                        style={{ margin: 0 }}
                      />
                      Required
                    </label>
                  )}
                  {hasUploading && (
                    <span
                      style={{ color: T.brand, fontWeight: 600 }}
                    >
                      Uploading…
                    </span>
                  )}
                  {!hasUploading && files.length > 0 && (
                    <span
                      style={{
                        color: T.success,
                        fontWeight: 600,
                      }}
                    >
                      {files.length} file{files.length > 1 ? "s" : ""}
                    </span>
                  )}
                  {typeof onRemoveType === "function" && (
                    <button
                      type="button"
                      onClick={() => handleRemoveType(type)}
                      style={{
                        background: "none",
                        border: "none",
                        cursor: "pointer",
                        color: T.inkHint,
                        padding: 4,
                        borderRadius: 4,
                        display: "flex",
                        alignItems: "center",
                      }}
                      title="Remove this document type"
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  )}
                </div>
              </div>

              {/* File list */}
              {files.length > 0 && (
                <div style={{ padding: "8px 14px", display: "grid", gap: 6 }}>
                  {files.map((f, i) => (
                    <div
                      key={i}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        padding: "6px 10px",
                        background: T.surfaceL,
                        borderRadius: T.radiusSm,
                        border: `1px solid ${T.border}`,
                      }}
                    >
                      <FileIcon name={f.name} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontWeight: 500,
                            color: T.ink,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {f.name}
                        </div>
                        <div
                          style={{
                            color: f.error ? T.danger : T.inkSub,
                          }}
                        >
                          {f.error || formatBytes(f.size)}
                          {f.fileUrl && (
                            <span style={{ color: T.success, marginLeft: 6 }}>
                              ✓ uploaded
                            </span>
                          )}
                        </div>
                      </div>
                      {!f.uploading && (
                        <button
                          onClick={() => removeFile(type, i)}
                          style={{
                            background: "none",
                            border: "none",
                            cursor: "pointer",
                            color: T.inkHint,
                            padding: 4,
                            borderRadius: 4,
                            display: "flex",
                            alignItems: "center",
                          }}
                          title="Remove file"
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                          </svg>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Upload zone */}
              <div
                style={{
                  padding: files.length > 0 ? "0 14px 12px" : "10px 14px 12px",
                }}
              >
                <TypeUploadZone onFiles={(fl) => handleFiles(type, fl)} />
                {uploadErrors[type] && (
                  <div style={{ color: T.danger, marginTop: 4 }}>
                    {uploadErrors[type]}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Custom document type adder */}
      {allowCustomTypes && (
      <div
        style={{
          marginTop: 12,
          display: "flex",
          gap: 8,
          alignItems: "center",
          padding: "10px 14px",
          background: T.surfaceL,
          border: `1px dashed ${T.border}`,
          borderRadius: T.radius,
        }}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke={T.inkSub}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
        <input
          style={{
            flex: 1,
            border: "none",
            background: "transparent",
            color: T.ink,
            outline: "none",
            fontFamily: "inherit",
          }}
          placeholder="Add custom document type…"
          value={customLabel}
          onChange={(e) => setCustomLabel(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addCustom()}
        />
        <button
          onClick={addCustom}
          disabled={!customLabel.trim()}
          style={{
            fontWeight: 600,
            padding: "5px 14px",
            borderRadius: T.radiusSm,
            border: "none",
            background: customLabel.trim() ? T.brand : T.surfaceM,
            color: customLabel.trim() ? "#fff" : T.inkHint,
            cursor: customLabel.trim() ? "pointer" : "default",
            transition: "all 0.15s",
            fontFamily: "inherit",
          }}
        >
          Add
        </button>
      </div>
      )}
    </div>
  );
}
