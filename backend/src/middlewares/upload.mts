// src/middlewares/upload.mts
//
// ─── PRODUCTION-READY UPLOAD MIDDLEWARE ──────────────────────────────────────
//
// Handles all file uploads across the application:
//   • GST documents          (PDF + images, 5 MB, single file)
//   • Warranty invoices      (PDF + images, 5 MB, single file)
//   • Ticket proof photos    (images only, 10 MB each, up to 5)
//   • Expense receipts       (images only, 10 MB each, up to 10)
//
// Security layers (in order):
//   1. Multer file filter  — MIME type + extension allowlist before the file lands on disk
//   2. Content validation  — reads file bytes to detect spoofed extensions / MIME types
//   3. AV scan             — optional ClamAV scan (set UPLOAD_AV_SCAN_ENABLED=true)
//   4. Sharp metadata      — rejects corrupt / non-image payloads before compression
//
// Storage strategy:
//   • PDF / GST / invoice  — disk storage directly into final directory (no re-encode needed)
//   • Images (proofs/receipts) — temp disk → validate → AV scan → Sharp compress → final dir
//     Using temp disk (not memory) avoids OOM under concurrent large uploads.
//
// Docker / volume notes:
//   • Set UPLOAD_BASE_DIR to your mounted volume path  e.g.  /data/uploads
//   • If UPLOAD_BASE_DIR is unset, defaults to  <cwd>/../data/uploads
//   • All subdirectories are auto-created on startup (recursive mkdir)
//   • Temp files are always cleaned up — on success and on error
//
// ENV variables (all optional — safe defaults are provided):
//   UPLOAD_BASE_DIR              Path to the upload root (absolute or relative to cwd)
//   UPLOAD_AV_SCAN_ENABLED       "true" to enable ClamAV scanning (default: false)
//   UPLOAD_AV_SCAN_CMD           ClamAV binary name (default: "clamscan")
//   UPLOAD_AV_SCAN_ARGS          Space-separated extra flags (default: "--no-summary")
//   UPLOAD_AV_FAIL_OPEN          "true" = skip on scan error; default true in dev, false in prod
//   UPLOAD_RATE_LIMIT_WINDOW_MS  Rate-limit window in ms  (default: 900000 = 15 min)
//   UPLOAD_RATE_LIMIT_MAX        Max requests per window  (default: 40)
//
// ─────────────────────────────────────────────────────────────────────────────

import multer, { type FileFilterCallback } from "multer";
import sharp from "sharp";
import path from "path";
import fs from "fs";
import { promisify } from "util";
import { execFile } from "child_process";
import rateLimit from "express-rate-limit";
import type { Request, Response, NextFunction } from "express";
import { AppError } from "@/middlewares/error.middleware.mts";

// ─── Directories ──────────────────────────────────────────────────────────────

const rawBaseDir =
  process.env.UPLOAD_BASE_DIR ?? path.join(process.cwd(), "../data/uploads");

/** Absolute path to the upload root. Mount your Docker volume here. */
export const BASE_DIR = path.isAbsolute(rawBaseDir)
  ? rawBaseDir
  : path.resolve(process.cwd(), rawBaseDir);

const UPLOAD_DIRS = {
  customer: path.join(BASE_DIR, "customers", "gst"),
  ticketProof: path.join(BASE_DIR, "tickets", "proofs"),
  warrantyInvoice: path.join(BASE_DIR, "warranties", "invoices"),
  expense: path.join(BASE_DIR, "expenses", "receipts"),
  temp: path.join(BASE_DIR, "_tmp"),
} as const;

// Auto-create all directories on startup — safe to call repeatedly
Object.values(UPLOAD_DIRS).forEach((dir) => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// ─── Size limits ──────────────────────────────────────────────────────────────

const GST_SIZE_LIMIT = 5 * 1024 * 1024; // 5 MB
const WARRANTY_INVOICE_SIZE_LIMIT = 5 * 1024 * 1024; // 5 MB
const PROOF_SIZE_LIMIT = 10 * 1024 * 1024; // 10 MB (pre-compression)
const RECEIPT_SIZE_LIMIT = 10 * 1024 * 1024; // 10 MB (pre-compression)
const MAX_PROOF_FILES = 5;
const MAX_RECEIPT_FILES = 10;

// ─── Allowed types ────────────────────────────────────────────────────────────

const GST_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const GST_EXT = new Set([".pdf", ".jpg", ".jpeg", ".png", ".webp"]);

const WARRANTY_INVOICE_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const WARRANTY_INVOICE_EXT = new Set([
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
]);

const IMG_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const IMG_EXT = new Set([".jpg", ".jpeg", ".png", ".webp"]);

/** Sharp-recognized format strings for image validation */
const IMAGE_FORMATS = new Set(["jpeg", "png", "webp"]);

// ─── Antivirus config ─────────────────────────────────────────────────────────

const execFileAsync = promisify(execFile);

const AV_SCAN_ENABLED = process.env.UPLOAD_AV_SCAN_ENABLED === "true";
const AV_SCAN_CMD = process.env.UPLOAD_AV_SCAN_CMD ?? "clamscan";
const AV_SCAN_ARGS = (process.env.UPLOAD_AV_SCAN_ARGS ?? "--no-summary")
  .split(" ")
  .map((s) => s.trim())
  .filter(Boolean);

// In development: fail-open by default so missing ClamAV doesn't block dev work.
// In production: fail-closed (upload rejected if AV scanner is unavailable).
const AV_FAIL_OPEN =
  process.env.UPLOAD_AV_FAIL_OPEN === "true" ||
  (process.env.NODE_ENV ?? "development") === "development";

// ─── Rate limiter ─────────────────────────────────────────────────────────────

const UPLOAD_WINDOW_MS = parseInt(
  process.env.UPLOAD_RATE_LIMIT_WINDOW_MS ?? "900000",
  10,
);
const UPLOAD_MAX_REQUESTS = parseInt(
  process.env.UPLOAD_RATE_LIMIT_MAX ?? "40",
  10,
);

export const uploadRateLimiter = rateLimit({
  windowMs: Number.isFinite(UPLOAD_WINDOW_MS)
    ? UPLOAD_WINDOW_MS
    : 15 * 60 * 1000,
  max: Number.isFinite(UPLOAD_MAX_REQUESTS) ? UPLOAD_MAX_REQUESTS : 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many upload requests, please try again later.",
  },
});

// ─── File filters (Multer layer — first line of defence) ─────────────────────
//
// These run before the file hits disk. They check the MIME type declared by the
// client AND the file extension. Both must be in the allowlist.
//
// NOTE: A determined attacker can spoof both values.  The true content check
// happens later in _assertSafeAndValidDocument / _assertSafeAndValidImage.

const gstFileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback,
): void => {
  const ext = path.extname(file.originalname).toLowerCase();
  const mime = file.mimetype.toLowerCase();
  if (!GST_EXT.has(ext) || !GST_MIME.has(mime)) {
    cb(
      new Error(
        "Only PDF, JPG, PNG, and WEBP files are allowed for GST documents",
      ),
    );
    return;
  }
  cb(null, true);
};

const warrantyInvoiceFileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback,
): void => {
  const ext = path.extname(file.originalname).toLowerCase();
  const mime = file.mimetype.toLowerCase();
  if (!WARRANTY_INVOICE_EXT.has(ext) || !WARRANTY_INVOICE_MIME.has(mime)) {
    cb(
      new Error(
        "Only PDF, JPG, PNG, and WEBP files are allowed for warranty invoices",
      ),
    );
    return;
  }
  cb(null, true);
};

const proofFileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback,
): void => {
  const ext = path.extname(file.originalname).toLowerCase();
  const mime = file.mimetype.toLowerCase();
  if (!IMG_EXT.has(ext) || !IMG_MIME.has(mime)) {
    cb(
      new Error("Only JPG, PNG, and WEBP images are allowed for proof photos"),
    );
    return;
  }
  cb(null, true);
};

const receiptFileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback,
): void => {
  const ext = path.extname(file.originalname).toLowerCase();
  const mime = file.mimetype.toLowerCase();
  if (!IMG_EXT.has(ext) || !IMG_MIME.has(mime)) {
    cb(new Error("Only JPG, PNG, and WEBP images are allowed for receipts"));
    return;
  }
  cb(null, true);
};

// ─── Multer instances ─────────────────────────────────────────────────────────
//
// GST and warranty invoices land directly in their final directories — no
// re-encoding needed because PDFs must be stored as-is.
//
// Proof photos and receipts land in _tmp first so we can validate + AV-scan
// the actual file bytes before we compress and move them to the final directory.
// Using disk (not memory) for temp avoids OOM when multiple large images arrive
// concurrently under load.

const uploadCustomerGst = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIRS.customer),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(
        null,
        `gst-customer-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`,
      );
    },
  }),
  fileFilter: gstFileFilter,
  limits: { fileSize: GST_SIZE_LIMIT, files: 1, fields: 40 },
}).single("gstDocument");

const uploadWarrantyInvoice = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIRS.warrantyInvoice),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(
        null,
        `invoice-warranty-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`,
      );
    },
  }),
  fileFilter: warrantyInvoiceFileFilter,
  limits: { fileSize: WARRANTY_INVOICE_SIZE_LIMIT, files: 1, fields: 20 },
}).single("invoiceDocument");

const uploadTicketProofsToTemp = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIRS.temp),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(
        null,
        `tmp-proof-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`,
      );
    },
  }),
  fileFilter: proofFileFilter,
  limits: { fileSize: PROOF_SIZE_LIMIT, files: MAX_PROOF_FILES, fields: 20 },
}).array("proofPhotos", MAX_PROOF_FILES);

const uploadReceiptsToTemp = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIRS.temp),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(
        null,
        `tmp-receipt-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`,
      );
    },
  }),
  fileFilter: receiptFileFilter,
  limits: {
    fileSize: RECEIPT_SIZE_LIMIT,
    files: MAX_RECEIPT_FILES,
    fields: 30,
  },
}).array("receipts", MAX_RECEIPT_FILES);

// ─── Sharp compression ────────────────────────────────────────────────────────
//
// Strategy: quality first, size second.
//   JPEG  → mozjpeg quality 92  (~40 % smaller than uncompressed, excellent quality)
//   PNG   → compressionLevel 6  (balanced; level 9 gives <1 % gain for 3× CPU cost)
//   WEBP  → quality 90, effort 5 (lossless WebP is larger than JPEG 92 — avoid)
//
// Resize cap: 2400 px on the longest edge. withoutEnlargement prevents upscaling.
//
// Output uses sharded directories (yyyy/mm/dd/hh) so no single directory
// grows beyond ~a few thousand files — important for filesystem performance
// on Docker volumes.

async function _compressAndSaveImage(
  file: Express.Multer.File,
  outputDir: string,
  filePrefix: string,
): Promise<string> {
  const ext = path.extname(file.originalname).toLowerCase();
  const outPath = _buildShardedOutputPath(outputDir, filePrefix, ext);

  // Validate content and run AV scan before we do any work
  await _assertSafeAndValidImage(file);
  await _scanFileForVirus(file.path);

  let pipeline = sharp(file.path).resize({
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

  // Always clean up the temp file
  _deleteFile(file.path);

  return path.relative(BASE_DIR, outPath).split(path.sep).join("/");
}

async function _compressProof(file: Express.Multer.File): Promise<string> {
  return _compressAndSaveImage(file, UPLOAD_DIRS.ticketProof, "ticket-proof");
}

async function _compressReceipt(file: Express.Multer.File): Promise<string> {
  return _compressAndSaveImage(file, UPLOAD_DIRS.expense, "receipt");
}

// ─── Middleware: GST document upload ─────────────────────────────────────────
//
// Field name  : gstDocument  (single file)
// Writes      : req.body.gstImageUrl
// Allowed     : PDF, JPG, PNG, WEBP  ≤ 5 MB
// Optional    : yes — if no file, middleware calls next() and moves on

export function gstUploadMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    uploadCustomerGst(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (req.file?.path) _deleteFile(req.file.path);
        if (err.code === "LIMIT_FILE_SIZE")
          return next(
            new AppError(
              "File is too large. Maximum allowed: 5 MB for GST documents.",
              400,
            ),
          );
        return next(new AppError(`Upload error: ${err.message}`, 400));
      }
      if (err instanceof Error) {
        if (req.file?.path) _deleteFile(req.file.path);
        return next(new AppError(err.message, 400));
      }

      if (!req.file) return next(); // field is optional

      _scanFileForVirus(req.file.path)
        .then(() =>
          _assertSafeAndValidDocument({
            filePath: req.file!.path,
            originalName: req.file!.originalname,
            mimeType: req.file!.mimetype,
            allowPdf: true,
          }),
        )
        .then(() => {
          req.body.gstImageUrl = path
            .relative(BASE_DIR, req.file!.path)
            .split(path.sep)
            .join("/");
          next();
        })
        .catch((e: unknown) => {
          _deleteFile(req.file!.path);
          return next(
            e instanceof AppError ? e : new AppError((e as Error).message, 400),
          );
        });
    });
  };
}

// ─── Middleware: warranty invoice upload ─────────────────────────────────────
//
// Field name  : invoiceDocument  (single file)
// Writes      : req.body.invoiceUrl
// Allowed     : PDF, JPG, PNG, WEBP  ≤ 5 MB
// Optional    : yes — warranty can be created without an invoice

export function warrantyInvoiceUploadMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    uploadWarrantyInvoice(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (req.file?.path) _deleteFile(req.file.path);
        if (err.code === "LIMIT_FILE_SIZE")
          return next(
            new AppError(
              "File is too large. Maximum allowed: 5 MB for warranty invoices.",
              400,
            ),
          );
        return next(new AppError(`Upload error: ${err.message}`, 400));
      }
      if (err instanceof Error) {
        if (req.file?.path) _deleteFile(req.file.path);
        return next(new AppError(err.message, 400));
      }

      if (!req.file) return next(); // optional

      _scanFileForVirus(req.file.path)
        .then(() =>
          _assertSafeAndValidDocument({
            filePath: req.file!.path,
            originalName: req.file!.originalname,
            mimeType: req.file!.mimetype,
            allowPdf: true,
          }),
        )
        .then(() => {
          req.body.invoiceUrl = path
            .relative(BASE_DIR, req.file!.path)
            .split(path.sep)
            .join("/");
          next();
        })
        .catch((e: unknown) => {
          _deleteFile(req.file!.path);
          return next(
            e instanceof AppError ? e : new AppError((e as Error).message, 400),
          );
        });
    });
  };
}

// ─── Middleware: ticket proof photo uploads ───────────────────────────────────
//
// Field name  : proofPhotos  (array, max 5 files)
// Writes      : req.body.proofPhotoUrls  (string[])
// Allowed     : JPG, PNG, WEBP  ≤ 10 MB each  (compressed before storage)
// Optional    : yes — if no files, middleware calls next() and moves on
//
// Pipeline per file:
//   temp disk → content validate → AV scan → Sharp compress → final dir → delete temp

export function ticketProofUploadMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    uploadTicketProofsToTemp(req, res, async (err: unknown) => {
      if (err instanceof multer.MulterError) {
        const tempFiles =
          (req.files as Express.Multer.File[] | undefined) ?? [];
        tempFiles.forEach((file) => {
          if (file.path) _deleteFile(file.path);
        });
        if (err.code === "LIMIT_FILE_SIZE")
          return next(
            new AppError("Each proof photo must be smaller than 10 MB.", 400),
          );
        if (err.code === "LIMIT_FILE_COUNT")
          return next(
            new AppError(
              `Maximum ${MAX_PROOF_FILES} proof photos per request.`,
              400,
            ),
          );
        return next(new AppError(`Upload error: ${err.message}`, 400));
      }
      if (err instanceof Error) return next(new AppError(err.message, 400));

      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (files.length === 0) return next(); // optional field

      try {
        const urls: string[] = [];
        for (const file of files) {
          // Sequential — avoids overwhelming Sharp with concurrent large images
          urls.push(await _compressProof(file));
        }
        req.body.proofPhotoUrls = urls;
        next();
      } catch (e) {
        // Clean up any temp files that weren't already deleted
        files.forEach((f) => {
          if (f.path) _deleteFile(f.path);
        });
        return next(
          new AppError(`Image processing failed: ${(e as Error).message}`, 500),
        );
      }
    });
  };
}

// ─── Middleware: expense receipt uploads ──────────────────────────────────────
//
// Field name  : receipts  (array, max 10 files)
// Writes      : req.body.receiptUrl  (string[])
// Allowed     : JPG, PNG, WEBP  ≤ 10 MB each  (compressed before storage)
// Optional    : yes for PATCH; required at the DTO/controller layer for POST
//
// Pipeline per file:
//   temp disk → content validate → AV scan → Sharp compress → final dir → delete temp

export function receiptUploadMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    uploadReceiptsToTemp(req, res, async (err: unknown) => {
      if (err instanceof multer.MulterError) {
        const tempFiles =
          (req.files as Express.Multer.File[] | undefined) ?? [];
        tempFiles.forEach((file) => {
          if (file.path) _deleteFile(file.path);
        });
        if (err.code === "LIMIT_FILE_SIZE")
          return next(
            new AppError("Each receipt must be smaller than 10 MB.", 400),
          );
        if (err.code === "LIMIT_FILE_COUNT")
          return next(
            new AppError(
              `Maximum ${MAX_RECEIPT_FILES} receipts per request.`,
              400,
            ),
          );
        return next(new AppError(`Upload error: ${err.message}`, 400));
      }
      if (err instanceof Error) return next(new AppError(err.message, 400));

      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (files.length === 0) return next(); // DTO handles "required" enforcement

      try {
        const urls: string[] = [];
        for (const file of files) {
          urls.push(await _compressReceipt(file));
        }
        req.body.receiptUrl = urls;
        next();
      } catch (e) {
        files.forEach((f) => {
          if (f.path) _deleteFile(f.path);
        });
        return next(
          new AppError(
            `Receipt processing failed: ${(e as Error).message}`,
            500,
          ),
        );
      }
    });
  };
}

// ─── Delete helpers (call from controllers/services when replacing files) ─────

export function deleteGstFile(storedPath: string | null | undefined): void {
  if (!storedPath) return;
  _deleteFile(path.join(BASE_DIR, storedPath.replace(/\//g, path.sep)));
}

export function deleteWarrantyInvoiceFile(
  storedPath: string | null | undefined,
): void {
  if (!storedPath) return;
  _deleteFile(path.join(BASE_DIR, storedPath.replace(/\//g, path.sep)));
}

export function deleteProofFiles(
  storedPaths: string[] | null | undefined,
): void {
  if (!storedPaths?.length) return;
  storedPaths.forEach((p) =>
    _deleteFile(path.join(BASE_DIR, p.replace(/\//g, path.sep))),
  );
}

export function deleteReceiptFiles(
  storedPaths: string[] | null | undefined,
): void {
  if (!storedPaths?.length) return;
  storedPaths.forEach((p) =>
    _deleteFile(path.join(BASE_DIR, p.replace(/\//g, path.sep))),
  );
}

// ─── Global error cleanup middleware ─────────────────────────────────────────
//
// Register this AFTER your route handlers in app.ts so any uncaught error
// still cleans up uploaded temp files:
//
//   app.use(cleanupUploadOnError);

export function cleanupUploadOnError(
  err: unknown,
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  if (req.file?.path) _deleteFile(req.file.path);
  const files = req.files as Express.Multer.File[] | undefined;
  if (Array.isArray(files))
    files.forEach((f) => {
      if (f.path) _deleteFile(f.path);
    });
  next(err);
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

function _deleteFile(filePath: string): void {
  fs.unlink(filePath, (e) => {
    if (e && e.code !== "ENOENT")
      process.stderr.write(
        `[upload] Failed to delete: ${filePath} — ${e.message}\n`,
      );
  });
}

/**
 * Builds a sharded output path:  outputDir/yyyy/mm/dd/hh/<prefix>-<ts>-<rand><ext>
 *
 * Sharding prevents single directories from growing too large on high-volume
 * installs (important for ext4 / overlayfs on Docker volumes).
 */
function _buildShardedOutputPath(
  baseDir: string,
  filePrefix: string,
  ext: string,
): string {
  const now = new Date();
  const yyyy = `${now.getUTCFullYear()}`;
  const mm = `${now.getUTCMonth() + 1}`.padStart(2, "0");
  const dd = `${now.getUTCDate()}`.padStart(2, "0");
  const hh = `${now.getUTCHours()}`.padStart(2, "0"); // hourly sharding for busy installs

  const dir = path.join(baseDir, yyyy, mm, dd, hh);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const filename = `${filePrefix}-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
  return path.join(dir, filename);
}

/**
 * Optionally runs ClamAV on the file at filePath.
 *
 * Behaviour matrix:
 *   UPLOAD_AV_SCAN_ENABLED=false  → skips entirely (default)
 *   Scan exits 0                  → file is clean, resolve
 *   Scan exits 1 / prints FOUND   → VIRUS DETECTED → throws AppError 400
 *   Scan unavailable + fail-open  → logs warning, resolves (dev default)
 *   Scan unavailable + fail-closed → throws AppError 503 (prod default)
 */
async function _scanFileForVirus(filePath: string): Promise<void> {
  if (!AV_SCAN_ENABLED) return;

  try {
    await execFileAsync(AV_SCAN_CMD, [...AV_SCAN_ARGS, filePath], {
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

    if (AV_FAIL_OPEN) {
      process.stderr.write(
        `[upload] Virus scan skipped (fail-open): ${filePath} — ${err.message}\n`,
      );
      return;
    }

    throw new AppError("Virus scan failed. Please try again.", 503);
  }
}

/** Thin wrapper so image paths pass the same validation as document paths. */
async function _assertSafeAndValidImage(
  file: Express.Multer.File,
): Promise<void> {
  await _assertSafeAndValidDocument({
    filePath: file.path,
    originalName: file.originalname,
    mimeType: file.mimetype,
    allowPdf: false,
  });
}

/**
 * Deep content validation — reads the actual file bytes, not just the
 * client-supplied extension / MIME.
 *
 * Checks performed:
 *   1. PDF magic bytes (%PDF-) — allow only when allowPdf=true; reject MIME/ext mismatch
 *   2. Sharp metadata — rejects corrupt files outright
 *   3. Format vs extension match (e.g. a JPEG renamed to .png is rejected)
 *   4. Format vs MIME type match
 */
async function _assertSafeAndValidDocument(params: {
  filePath: string;
  originalName: string;
  mimeType: string;
  allowPdf: boolean;
}): Promise<void> {
  const ext = path.extname(params.originalName).toLowerCase();
  const mime = params.mimeType.toLowerCase();

  // Read the first 16 bytes for magic-byte detection
  const fileHead = await fs.promises.readFile(params.filePath, {
    encoding: null,
  });
  const head = fileHead.subarray(0, 16);
  const isPdf = head.subarray(0, 5).toString("utf8") === "%PDF-";

  if (isPdf) {
    if (!params.allowPdf)
      throw new AppError(
        "PDF files are not allowed for this upload field.",
        400,
      );
    if (ext !== ".pdf" || mime !== "application/pdf")
      throw new AppError("File type mismatch detected in upload.", 400);
    return; // PDF is valid — no further checks needed
  }

  // For images, use Sharp to read metadata (also catches corrupt / truncated files)
  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(params.filePath).metadata();
  } catch {
    throw new AppError("Invalid or corrupted image file.", 400);
  }

  const format = metadata.format ?? "";
  if (!IMAGE_FORMATS.has(format))
    throw new AppError("Unsupported file content.", 400);

  // Extension must match actual format
  if (
    (format === "jpeg" && !(ext === ".jpg" || ext === ".jpeg")) ||
    (format === "png" && ext !== ".png") ||
    (format === "webp" && ext !== ".webp")
  ) {
    throw new AppError("File extension does not match file content.", 400);
  }

  // MIME type must match actual format
  if (
    (format === "jpeg" && mime !== "image/jpeg") ||
    (format === "png" && mime !== "image/png") ||
    (format === "webp" && mime !== "image/webp")
  ) {
    throw new AppError("MIME type does not match file content.", 400);
  }
}
