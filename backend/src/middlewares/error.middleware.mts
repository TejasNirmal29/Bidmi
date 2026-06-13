import { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import fs from "fs";
import path from "path";

const rawBaseDir =
  process.env.UPLOAD_BASE_DIR ?? path.join(process.cwd(), "../data/uploads");

const BASE_DIR = path.isAbsolute(rawBaseDir)
  ? rawBaseDir
  : path.resolve(process.cwd(), rawBaseDir);

// ─── AppError ─────────────────────────────────────────────────────────────────
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly isOperational: boolean;

  constructor(message: string, statusCode: number = 500) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;
    Object.setPrototypeOf(this, new.target.prototype);
    Error.captureStackTrace(this, this.constructor);
  }
}

// ─── Global error handler ─────────────────────────────────────────────────────
export const globalErrorHandler = (
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  const log = (req as any).log ?? console;
  deleteUploadedPathsFromBody(req);

  // 1. Zod validation errors
  if (err instanceof ZodError) {
    const first = err.issues[0];
    res.status(400).json({
      success: false,
      message: first?.message ?? "Validation error",
      errors: { field: first?.path.join("."), message: first?.message },
    });
    return;
  }

  // 2. Known operational errors (AppError thrown in service/controller)
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
    });
    return;
  }

  // 3. Prisma P-code errors — unique constraint, not found, FK violation
  //    These have a `code` field starting with "P" e.g. P2002, P2025
  if (isPrismaKnownError(err)) {
    const { status, message } = mapPrismaError(err);
    res.status(status).json({ success: false, message });
    return;
  }

  if (isPrismaValidationError(err)) {
    log.error(
      { err },
      "[prisma validation] bad query args — check skip/take/where",
    );
    res.status(500).json({
      success: false,
      message: "A database query error occurred. Please try again.",
    });
    return;
  }

  // 5. Everything else — always log so nothing is invisible
  log.error({ err }, "[unhandled error]");
  res.status(500).json({
    success: false,
    message: "An unexpected error occurred. Please try again.",
  });
};

function deleteUploadedPath(storedPath: unknown): void {
  if (typeof storedPath !== "string" || !storedPath) return;

  const absolutePath = path.join(BASE_DIR, storedPath.replace(/\//g, path.sep));
  fs.unlink(absolutePath, (e) => {
    if (e && e.code !== "ENOENT") {
      console.error(
        `[upload] Failed to delete uploaded file during error cleanup: ${absolutePath} — ${e.message}`,
      );
    }
  });
}

function deleteUploadedPathsFromBody(req: Request): void {
  const body = req.body as Record<string, unknown> | undefined;
  if (!body) return;

  deleteUploadedPath(body.gstImageUrl);
  deleteUploadedPath(body.invoiceUrl);

  if (Array.isArray(body.proofPhotoUrls)) {
    body.proofPhotoUrls.forEach(deleteUploadedPath);
  }

  if (Array.isArray(body.receiptUrl)) {
    body.receiptUrl.forEach(deleteUploadedPath);
  }
}

// ─── Prisma type guards ───────────────────────────────────────────────────────

interface PrismaKnownError {
  code: string;
  meta?: {
    target?: string[];
    cause?: string;
    field_name?: string;
    modelName?: string;
  };
}

function isPrismaKnownError(err: unknown): err is PrismaKnownError {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    typeof (err as any).code === "string" &&
    (err as any).code.startsWith("P")
  );
}

function isPrismaValidationError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as any).name === "PrismaClientValidationError"
  );
}

// ─── Prisma P-code → HTTP mapping ─────────────────────────────────────────────
function mapPrismaError(err: PrismaKnownError): {
  status: number;
  message: string;
} {
  switch (err.code) {
    case "P2002": {
      const field = err.meta?.target?.join(", ") ?? "field";
      return {
        status: 409,
        message: `A record with this ${field} already exists.`,
      };
    }
    case "P2025":
      return { status: 404, message: "Record not found." };
    case "P2003": {
      const details =
        err.meta?.field_name ?? err.meta?.cause ?? err.meta?.modelName;
      return {
        status: 400,
        message: details
          ? `Related record not found (${details}).`
          : "Related record not found.",
      };
    }
    case "P2016":
      return { status: 404, message: "Record does not exist." };
    default:
      return { status: 500, message: "A database error occurred." };
  }
}
