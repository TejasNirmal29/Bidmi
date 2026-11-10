// src/middlewares/upload.mts
//
// ─── FILE UPLOAD MIDDLEWARE ───────────────────────────────────────────────────
//
// Single generic upload handler for all file-URL fields in the schema:
//   • RFQ attachments         (rfq_attachments.fileUrl)
//   • Quotation documents     (quotation_documents.fileUrl)
//   • Vendor documents        (vendor_documents.fileUrl)
//   • PO documents            (purchase_order_documents.fileUrl)
//   • Vendor GST / profile    (vendor_documents.fileUrl)
//
// Storage:  Local disk / Docker volume
// Serve:    Express static on /uploads  →  stored path is returned as-is
// Return:   { url: "/uploads/rfq/2026/06/13/14/file-xxx.pdf" }
//
// ─── ENV vars (all optional — safe defaults) ──────────────────────────────────
//   UPLOAD_BASE_DIR              Absolute path to upload root  (default: <cwd>/../data/uploads)
//   UPLOAD_AV_SCAN_ENABLED       "true" to enable ClamAV  (default: false)
//   UPLOAD_AV_SCAN_CMD           ClamAV binary  (default: "clamscan")
//   UPLOAD_AV_SCAN_ARGS          Space-separated extra flags  (default: "--no-summary")
//   UPLOAD_AV_SCAN_HOST/PORT     Optional clamd TCP endpoint (used by production)
//   UPLOAD_AV_FAIL_OPEN          "true" = skip on scan error; dev default true, prod false
//   UPLOAD_RATE_LIMIT_WINDOW_MS  Rate-limit window ms  (default: 900000 = 15 min)
//   UPLOAD_RATE_LIMIT_MAX        Max requests per window  (default: 60)
//
// ─── Docker / volume notes ───────────────────────────────────────────────────
//   Production host path: /mnt/racca-data/bidmi/uploads
//   Container mount:      UPLOAD_BASE_DIR=/data/uploads
//   Stored URLs in DB:    /uploads/rfq/...  (served via authenticated handler)
//
// ─────────────────────────────────────────────────────────────────────────────

import multer, { type FileFilterCallback } from "multer";
import sharp from "sharp";
import type { Metadata } from "sharp";
import path from "path";
import fs from "fs";
import { promisify } from "util";
import net from "node:net";
import { execFile } from "child_process";
import rateLimit from "express-rate-limit";
import type { Request, Response, NextFunction } from "express";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";
import { decrementStorageUsed, reserveStorageBytes } from "@/lib/planLimits.mts";

// ─── Directory setup ──────────────────────────────────────────────────────────

const rawBaseDir =
  process.env.UPLOAD_BASE_DIR ?? path.join(process.cwd(), "../data/uploads");

/** Absolute path to upload root. Point your Docker volume here. */
export const UPLOAD_BASE_DIR = path.isAbsolute(rawBaseDir)
  ? rawBaseDir
  : path.resolve(process.cwd(), rawBaseDir);

/**
 * Sub-directory per entity type.
 * Each maps to a schema table's fileUrl / attachmentUrl column.
 *
 *   rfq          → rfq_attachments.fileUrl
 *   quotation    → quotation_documents.fileUrl
 *   vendor       → vendor_documents.fileUrl  (GST, certs, etc.)
 *   po           → purchase_order_documents.fileUrl
 *   negotiation  → negotiation_messages.attachmentUrl
 */
export const UPLOAD_ENTITY_DIRS = {
  rfq: path.join(UPLOAD_BASE_DIR, "rfq"),
  quotation: path.join(UPLOAD_BASE_DIR, "quotation"),
  vendor: path.join(UPLOAD_BASE_DIR, "vendor"),
  po: path.join(UPLOAD_BASE_DIR, "po"),
  negotiation: path.join(UPLOAD_BASE_DIR, "negotiation"),
  procurement: path.join(UPLOAD_BASE_DIR, "procurement"),
  _tmp: path.join(UPLOAD_BASE_DIR, "_tmp"),
} as const;

export type UploadEntityType = keyof typeof UPLOAD_ENTITY_DIRS;

// Auto-create all directories on startup
Object.values(UPLOAD_ENTITY_DIRS).forEach((dir) => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// ─── Size limits ──────────────────────────────────────────────────────────────

const configuredUploadMb = Number.parseInt(
  process.env.UPLOAD_MAX_FILE_SIZE_MB ?? "10",
  10,
);
const FILE_SIZE_LIMIT =
  (Number.isFinite(configuredUploadMb) && configuredUploadMb > 0
    ? configuredUploadMb
    : 10) * 1024 * 1024;
const PDF_SIZE_LIMIT = FILE_SIZE_LIMIT;
const IMG_SIZE_LIMIT = FILE_SIZE_LIMIT;
const MAX_FILES = 10;

// ─── Allowed types ────────────────────────────────────────────────────────────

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

const ALLOWED_EXT = new Set([
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".zip",
]);

const IMAGE_FORMATS = new Set(["jpeg", "png", "webp"]);

// ─── AV config ────────────────────────────────────────────────────────────────

const execFileAsync = promisify(execFile);

const AV_ENABLED = process.env.UPLOAD_AV_SCAN_ENABLED === "true";
export const VIRUS_SCAN_ENABLED = AV_ENABLED;
const AV_CMD = process.env.UPLOAD_AV_SCAN_CMD ?? "clamscan";
const AV_HOST = process.env.UPLOAD_AV_SCAN_HOST?.trim();
const AV_PORT = Number.parseInt(process.env.UPLOAD_AV_SCAN_PORT ?? "3310", 10);
const AV_ARGS = (process.env.UPLOAD_AV_SCAN_ARGS ?? "--no-summary")
  .split(" ")
  .map((s) => s.trim())
  .filter(Boolean);
const AV_FAIL_OPEN =
  process.env.UPLOAD_AV_FAIL_OPEN === "true" ||
  (process.env.NODE_ENV ?? "development") === "development";

// ─── Rate limiter ─────────────────────────────────────────────────────────────

const WINDOW_MS = parseInt(
  process.env.UPLOAD_RATE_LIMIT_WINDOW_MS ?? "900000",
  10,
);
const MAX_REQ = parseInt(process.env.UPLOAD_RATE_LIMIT_MAX ?? "60", 10);

export const uploadRateLimiter = rateLimit({
  windowMs: Number.isFinite(WINDOW_MS) ? WINDOW_MS : 15 * 60 * 1000,
  max: Number.isFinite(MAX_REQ) ? MAX_REQ : 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many upload requests — please try again later.",
  },
});

// ─── Multer: temp storage ─────────────────────────────────────────────────────
//
// Every upload lands in _tmp first.
// After content validation + optional AV scan:
//   - PDFs  → moved directly to entity dir
//   - Images → Sharp-compressed, saved to entity dir, temp deleted

const fileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback,
): void => {
  const ext = path.extname(file.originalname).toLowerCase();
  const mime = file.mimetype.toLowerCase();
  if (!ALLOWED_EXT.has(ext) || !ALLOWED_MIME.has(mime)) {
    cb(new Error("Only PDF, images, Word, Excel, and ZIP files are allowed."));
    return;
  }
  cb(null, true);
};

const multerToTemp = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_ENTITY_DIRS._tmp),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `tmp-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
    },
  }),
  fileFilter,
  limits: {
    fileSize: Math.max(PDF_SIZE_LIMIT, IMG_SIZE_LIMIT),
    files: MAX_FILES,
    fields: 20,
  },
});

/** Accept both "files" (generic upload) and "documents" (quotation attach). */
function collectUploadedFiles(req: Request): Express.Multer.File[] {
  const raw = req.files;
  if (!raw) return req.file ? [req.file] : [];
  if (Array.isArray(raw)) return raw;
  const grouped = raw as Record<string, Express.Multer.File[]>;
  return [...(grouped.files ?? []), ...(grouped.documents ?? [])];
}

function runMulterUpload(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  multerToTemp.fields([
    { name: "files", maxCount: MAX_FILES },
    { name: "documents", maxCount: MAX_FILES },
  ])(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      _cleanupReqFiles(req);
      if (err.code === "LIMIT_FILE_SIZE")
        return next(new AppError("File exceeds the 10 MB limit.", 400));
      if (err.code === "LIMIT_FILE_COUNT")
        return next(
          new AppError(`Maximum ${MAX_FILES} files per request.`, 400),
        );
      return next(new AppError(`Upload error: ${err.message}`, 400));
    }
    if (err instanceof Error) {
      _cleanupReqFiles(req);
      return next(new AppError(err.message, 400));
    }
    next();
  });
}

// ─── Core processor ───────────────────────────────────────────────────────────

/**
 * Validates, optionally compresses, and moves a temp file to its final entity dir.
 * Returns the URL path relative to UPLOAD_BASE_DIR, e.g.
 *   "/uploads/rfq/2026/06/13/14/rfq-1718270400000-123456789.jpg"
 *
 * This value is stored verbatim in all fileUrl / attachmentUrl schema columns.
 * Express static serves it at:  GET /uploads/rfq/2026/...
 */
async function processUploadedFile(
  file: Express.Multer.File,
  entity: UploadEntityType,
  ownerUserId?: string,
  organizationId?: string | null,
): Promise<string> {
  const ext = path.extname(file.originalname).toLowerCase();
  const mime = file.mimetype.toLowerCase();
  const isPdf = mime === "application/pdf" || ext === ".pdf";
  const isOfficeOrZip =
    [".doc", ".docx", ".xls", ".xlsx", ".zip"].includes(ext) ||
    mime.includes("wordprocessingml") ||
    mime.includes("spreadsheetml") ||
    mime.includes("zip");

  // 1. Content validation
  await assertSafeContent({
    filePath: file.path,
    originalName: file.originalname,
    mime,
  });

  // 2. AV scan
  await scanForVirus(file.path);

  // 3. Build sharded output path (nests under orgId when present)
  const entityDir = UPLOAD_ENTITY_DIRS[entity];
  const outPath = buildShardedPath(
    entityDir,
    entity,
    ext,
    ownerUserId,
    organizationId,
  );

  if (isPdf || isOfficeOrZip) {
    await fs.promises.rename(file.path, outPath);
  } else {
    // Images: Sharp compress → final dir; delete temp
    await compressImage(file.path, outPath, ext);
    deleteFile(file.path);
  }

  if (organizationId) {
    let storedBytes = file.size ?? 0;
    try {
      storedBytes = (await fs.promises.stat(outPath)).size;
    } catch {
      /* use multer size */
    }
    try {
      await reserveStorageBytes(organizationId, storedBytes);
    } catch (error) {
      await fs.promises.unlink(outPath).catch(() => undefined);
      throw error;
    }
  }

  // Return as a URL path that Express static will serve
  // e.g.  /uploads/rfq/<orgId>/2026/06/13/14/rfq-xxx.pdf
  const relativePath = path
    .relative(UPLOAD_BASE_DIR, outPath)
    .split(path.sep)
    .join("/");

  return `/uploads/${relativePath}`;
}

// ─── Express middleware: single generic upload handler ────────────────────────
//
// Usage in routes:
//   router.post(
//     "/uploads",
//     uploadRateLimiter,
//     uploadMiddleware("rfq"),       ← entity type from route or query param
//   );
//
// Or with a dynamic entity from query string:
//   router.post("/uploads", uploadRateLimiter, dynamicUploadMiddleware);
//
// On success writes to res.locals:
//   res.locals.uploadedUrls: string[]   — all processed file URLs
//   res.locals.uploadedUrl:  string     — first file URL (single-upload convenience)

export function uploadMiddleware(entity: UploadEntityType) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ownerUserId = (req as AuthRequest).user?.sub;
    const organizationId = (req as AuthRequest).user?.organizationId ?? null;
    runMulterUpload(req, res, async (multerErr) => {
      if (multerErr) return next(multerErr);

      const files = collectUploadedFiles(req);
      if (files.length === 0)
        return next(new AppError("No files received.", 400));

      const savedUrls: string[] = [];
      try {
        const urls: string[] = [];
        for (const file of files) {
          // Sequential — prevents concurrent Sharp OOM on large payloads
          const url = await processUploadedFile(
            file,
            entity,
            ownerUserId,
            organizationId,
          );
          urls.push(url);
          savedUrls.push(url);
        }
        res.locals.uploadedUrls = urls;
        res.locals.uploadedUrl = urls[0];
        next();
      } catch (e) {
        _cleanupReqFiles(req);
        for (const url of savedUrls) {
          const relativePath = url.replace(/^\/uploads\//, "");
          const absolutePath = path.resolve(UPLOAD_BASE_DIR, relativePath);
          if (!absolutePath.startsWith(`${path.resolve(UPLOAD_BASE_DIR)}${path.sep}`)) continue;
          try {
            const { size } = await fs.promises.stat(absolutePath);
            await fs.promises.unlink(absolutePath);
            if (organizationId) await decrementStorageUsed(organizationId, size);
          } catch {
            // Keep the original upload error; a failed cleanup is not a reason
            // to leak filesystem paths or replace the actionable quota error.
          }
        }
        return next(
          e instanceof AppError ? e : new AppError((e as Error).message, 400),
        );
      }
    });
  };
}

/**
 * Runs multer only for multipart requests. JSON metadata routes skip file parsing.
 */
export function optionalUploadMiddleware(entity: UploadEntityType) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const contentType = req.headers["content-type"] ?? "";
    if (!contentType.includes("multipart/form-data")) {
      return next();
    }
    return uploadMiddleware(entity)(req, res, next);
  };
}

/**
 * Dynamic entity variant — reads `entity` from req.query or req.body.
 * Use when a single route handles uploads for multiple entity types.
 *
 * Example:  POST /api/uploads?entity=rfq
 */
export function dynamicUploadMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const raw = (req.query["entity"] ?? req.body?.entity ?? "") as string;
  if (!(raw in UPLOAD_ENTITY_DIRS) || raw === "_tmp") {
    return next(
      new AppError(
        `Invalid entity type. Allowed: ${Object.keys(UPLOAD_ENTITY_DIRS)
          .filter((k) => k !== "_tmp")
          .join(", ")}.`,
        400,
      ),
    );
  }
  uploadMiddleware(raw as UploadEntityType)(req, res, next);
}

/** After optional multipart upload, inject attachmentUrl into JSON body. */
export function mergeUploadedAttachmentUrl(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const uploadedUrl = res.locals.uploadedUrl as string | undefined;
  if (uploadedUrl && !req.body.attachmentUrl) {
    req.body.attachmentUrl = uploadedUrl;
  }
  next();
}

/** After optional multipart upload, inject fileUrl/displayName into JSON body. */
export function mergeUploadedDocumentUrl(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const uploadedUrl = res.locals.uploadedUrl as string | undefined;
  if (uploadedUrl && !req.body.fileUrl) {
    req.body.fileUrl = uploadedUrl;
  }

  const files = collectUploadedFiles(req);
  if (files.length > 0) {
    if (!req.body.displayName) {
      req.body.displayName = files[0].originalname;
    }
    if (!req.body.mimeType) {
      req.body.mimeType = files[0].mimetype;
    }
    if (!req.body.fileSizeBytes) {
      req.body.fileSizeBytes = files[0].size;
    }
  }

  next();
}

// ─── Delete helpers (call from services when replacing files) ─────────────────

/**
 * Deletes a previously uploaded file given its stored URL path.
 * Pass the value directly from the DB column, e.g.  "/uploads/rfq/2026/..."
 */
export function deleteUploadedFile(urlPath: string | null | undefined): void {
  if (!urlPath) return;
  // Strip leading /uploads/ prefix to get the path relative to UPLOAD_BASE_DIR
  const rel = urlPath.replace(/^\/uploads\//, "");
  deleteFile(path.join(UPLOAD_BASE_DIR, rel.split("/").join(path.sep)));
}

export function deleteUploadedFiles(
  urlPaths: (string | null | undefined)[] | null | undefined,
): void {
  if (!urlPaths?.length) return;
  urlPaths.forEach(deleteUploadedFile);
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

function deleteFile(filePath: string): void {
  fs.unlink(filePath, (e) => {
    if (e && e.code !== "ENOENT")
      process.stderr.write(
        `[upload] Failed to delete: ${filePath} — ${e.message}\n`,
      );
  });
}

function _cleanupReqFiles(req: Request): void {
  if (req.file?.path) deleteFile(req.file.path);
  const files = collectUploadedFiles(req);
  files.forEach((f) => {
    if (f.path) deleteFile(f.path);
  });
}

/**
 * Sharded output path:
 *   entityDir/[orgId/]yyyy/mm/dd/hh/<entity>-<ts>-<rand><ext>
 * Prevents any single directory from exceeding ~thousands of files.
 */
function buildShardedPath(
  baseDir: string,
  prefix: string,
  ext: string,
  ownerUserId?: string,
  organizationId?: string | null,
): string {
  const now = new Date();
  const yyyy = `${now.getUTCFullYear()}`;
  const mm = `${now.getUTCMonth() + 1}`.padStart(2, "0");
  const dd = `${now.getUTCDate()}`.padStart(2, "0");
  const hh = `${now.getUTCHours()}`.padStart(2, "0");

  const dir = organizationId
    ? path.join(baseDir, organizationId, yyyy, mm, dd, hh)
    : path.join(baseDir, yyyy, mm, dd, hh);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const ownerPrefix = ownerUserId ? `u-${ownerUserId}-` : "";
  const filename = `${ownerPrefix}${prefix}-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
  return path.join(dir, filename);
}

async function compressImage(
  srcPath: string,
  outPath: string,
  ext: string,
): Promise<void> {
  let pipeline = sharp(srcPath).resize({
    width: 2400,
    height: 2400,
    fit: "inside",
    withoutEnlargement: true,
  });

  if (ext === ".jpg" || ext === ".jpeg") {
    pipeline = pipeline.jpeg({ quality: 92, mozjpeg: true });
  } else if (ext === ".png") {
    pipeline = pipeline.png({ compressionLevel: 6, adaptiveFiltering: true });
  } else if (ext === ".webp") {
    pipeline = pipeline.webp({ quality: 90, effort: 5 });
  }

  await pipeline.toFile(outPath);
}

export async function assertSafeContent(params: {
  filePath: string;
  originalName: string;
  mime: string;
}): Promise<void> {
  const ext = path.extname(params.originalName).toLowerCase();
  const mime = params.mime.toLowerCase();

  const fileHead = await fs.promises.readFile(params.filePath, {
    encoding: null,
  });
  const head = fileHead.subarray(0, 16);
  const isPdf = head.subarray(0, 5).toString("utf8") === "%PDF-";

  if (isPdf) {
    if (ext !== ".pdf" || mime !== "application/pdf")
      throw new AppError("File type mismatch detected.", 400);
    return;
  }

  if ([".doc", ".docx", ".xls", ".xlsx", ".zip"].includes(ext)) {
    const expectedMime: Record<string, string> = {
      ".doc": "application/msword",
      ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ".xls": "application/vnd.ms-excel",
      ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ".zip": mime === "application/x-zip-compressed" ? mime : "application/zip",
    };
    if (mime !== expectedMime[ext])
      throw new AppError("MIME type does not match file extension.", 400);
    const zipBased = [".docx", ".xlsx", ".zip"].includes(ext);
    if (zipBased) {
      const isZip = head[0] === 0x50 && head[1] === 0x4b &&
        (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07);
      if (!isZip) throw new AppError("Invalid Office or ZIP file.", 400);
    }
    return;
  }

  // Image: validate via Sharp metadata
  let metadata: Metadata;
  try {
    metadata = await sharp(params.filePath).metadata();
  } catch {
    throw new AppError("Invalid or corrupted image file.", 400);
  }

  const format = metadata.format ?? "";
  if (!IMAGE_FORMATS.has(format))
    throw new AppError("Unsupported file format.", 400);

  // Extension must match actual content
  const extOk =
    (format === "jpeg" && (ext === ".jpg" || ext === ".jpeg")) ||
    (format === "png" && ext === ".png") ||
    (format === "webp" && ext === ".webp");
  if (!extOk)
    throw new AppError("File extension does not match file content.", 400);

  // MIME must match actual content
  const mimeOk =
    (format === "jpeg" && mime === "image/jpeg") ||
    (format === "png" && mime === "image/png") ||
    (format === "webp" && mime === "image/webp");
  if (!mimeOk)
    throw new AppError("MIME type does not match file content.", 400);
}

async function scanWithClamAvDaemon(filePath: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const socket = net.createConnection({ host: AV_HOST, port: AV_PORT });
    const input = fs.createReadStream(filePath);
    let response = "";
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      input.destroy();
      socket.destroy();
      reject(error);
    };
    socket.setTimeout(60_000, () => fail(Object.assign(new Error("ClamAV scan timed out"), { code: "ETIMEDOUT" })));
    socket.on("error", (error) => fail(error));
    socket.on("close", () => fail(Object.assign(new Error("ClamAV closed the scan connection without a result"), { code: "EIO" })));
    input.on("error", fail);
    socket.on("data", (chunk: Buffer | string) => {
      response += chunk.toString("utf8");
      if (!response.includes("\0")) return;
      settled = true;
      input.destroy();
      socket.destroy();
      const result = response.replace(/\0.*$/s, "").trim();
      if (/FOUND$/i.test(result)) reject(Object.assign(new Error(result), { code: 1 }));
      else if (/ OK$/i.test(result)) resolve();
      else reject(Object.assign(new Error(`ClamAV returned an invalid scan response: ${result.slice(-160)}`), { code: "EIO" }));
    });
    socket.on("connect", () => {
      socket.write("zINSTREAM\0");
      input.on("data", (chunk: Buffer | string) => {
        input.pause();
        const fileChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        const size = Buffer.allocUnsafe(4);
        size.writeUInt32BE(fileChunk.length);
        socket.write(Buffer.concat([size, fileChunk]), (error) => {
          if (error) return fail(error);
          input.resume();
        });
      });
      input.on("end", () => {
        const terminator = Buffer.alloc(4);
        socket.end(terminator);
      });
    });
  });
}

export async function scanForVirus(filePath: string): Promise<void> {
  if (!AV_ENABLED) return;
  try {
    if (AV_HOST) await scanWithClamAvDaemon(filePath);
    else await execFileAsync(AV_CMD, [...AV_ARGS, filePath], {
        windowsHide: true,
        maxBuffer: 1024 * 1024,
      });
  } catch (e) {
    const err = e as NodeJS.ErrnoException & {
      code?: number | string;
      stdout?: string;
      stderr?: string;
    };
    if (
      (typeof err.code === "number" && err.code === 1) ||
      /FOUND/i.test(`${err.stdout ?? ""}${err.stderr ?? ""}`)
    ) {
      throw new AppError("Malware detected in uploaded file.", 400);
    }
    if (err.code === "ENOENT") {
      if (AV_FAIL_OPEN) {
        process.stderr.write(
          `[upload] AV scan skipped (fail-open; binary missing): ${filePath} — ${err.message}\n`,
        );
        return;
      }
      throw new AppError(
        "Virus scan is not available. Uploads cannot be accepted until scanning is configured.",
        503,
      );
    }
    if (AV_FAIL_OPEN) {
      process.stderr.write(
        `[upload] AV scan skipped (fail-open; scan error): ${filePath} — ${err.message}\n`,
      );
      return;
    }
    throw new AppError("Virus scan failed. Please try again.", 503);
  }
}
