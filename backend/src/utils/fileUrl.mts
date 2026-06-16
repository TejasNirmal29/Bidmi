import { z } from "zod";

const BLOCKED_PREFIXES = ["javascript:", "data:", "vbscript:", "file:", "ftp:"];

const isProduction =
  (process.env.NODE_ENV ?? "development") === "production" ||
  process.env.NODE_ENV === "staging";

const ALLOWED_PROTOCOLS = isProduction ? ["https:"] : ["http:", "https:"];

/**
 * Validates attachment/document URLs to prevent arbitrary protocol injection.
 *
 * Accepts:
 *   • Relative paths starting with /uploads/  (all environments)
 *   • http(s) URLs pointing to /uploads/      (dev only — localhost proxy, Postman)
 *
 * Rejects:
 *   • javascript:, data:, vbscript:, ftp:, file: protocols
 *   • Path traversal (..)
 *   • Absolute http(s) URLs in production (must use relative /uploads/ paths)
 */
export function isAllowedFileUrl(url: string): boolean {
  const normalized = url.trim().toLowerCase();

  // Block protocol-injection attacks regardless of environment
  if (BLOCKED_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return false;
  }

  // Block path traversal
  if (url.includes("..")) return false;

  // Relative upload path — valid in all environments
  if (url.startsWith("/uploads/")) return true;

  // In dev only: allow absolute localhost URLs (Vite proxy, Postman, etc.)
  if (!isProduction) {
    try {
      const parsed = new URL(url);
      return (
        ALLOWED_PROTOCOLS.includes(parsed.protocol) &&
        (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") &&
        parsed.pathname.startsWith("/uploads/")
      );
    } catch {
      return false;
    }
  }

  return false;
}

export const fileUrlSchemaMessage =
  "fileUrl must be a relative /uploads/ path returned by the upload endpoint";

/**
 * Returns a Zod string schema that validates a file URL returned by
 * POST /api/uploads.  Use this for every fileUrl column in your DTOs.
 */
export function fileUrlField() {
  return z
    .string()
    .min(1, "File URL is required.")
    .max(1000, "File URL is too long.")
    .refine(isAllowedFileUrl, { message: fileUrlSchemaMessage });
}

/**
 * Optional fileUrl — same validation but the field may be absent / null.
 */
export function optionalFileUrlField() {
  return z
    .string()
    .max(1000, "File URL is too long.")
    .refine((val) => !val || isAllowedFileUrl(val), {
      message: "Invalid file URL.",
    })
    .optional()
    .nullable();
}
