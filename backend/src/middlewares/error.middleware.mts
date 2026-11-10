import { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";

// ─── AppError ─────────────────────────────────────────────────────────────────
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly isOperational: boolean;
  public readonly data?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode: number = 500,
    data?: Record<string, unknown>,
  ) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;
    this.data = data;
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

  if (err instanceof ZodError) {
    const first = err.issues[0];
    res.status(400).json({
      success: false,
      message: first?.message ?? "Validation error",
      errors: { field: first?.path.join("."), message: first?.message },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      ...(err.data ?? {}),
    });
    return;
  }

  // express.json / body-parser entity parse failures (malformed JSON, etc.)
  if (isBodyParserError(err)) {
    const status = Number((err as { status?: number; statusCode?: number }).status
      ?? (err as { statusCode?: number }).statusCode
      ?? 400);
    res.status(status >= 400 && status < 600 ? status : 400).json({
      success: false,
      message: "Invalid request body. Expected valid JSON.",
    });
    return;
  }

  if (isPrismaKnownError(err)) {
    const { status, message } = mapPrismaError(err);
    if (status === 500) log.error({ code: err.code, meta: err.meta }, "[database operation failed]");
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

  log.error({ err }, "[unhandled error]");
  res.status(500).json({
    success: false,
    message: "An unexpected error occurred. Please try again.",
  });
};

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
  if (typeof err !== "object" || err === null) return false;
  if (!("code" in err)) return false;
  const code = (err as { code: unknown }).code;
  return typeof code === "string" && code.startsWith("P");
}

function isPrismaValidationError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  return (err as { name?: unknown }).name === "PrismaClientValidationError";
}

function isBodyParserError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { type?: string; status?: number; statusCode?: number };
  if (typeof e.type === "string" && e.type.startsWith("entity.")) return true;
  const status = e.status ?? e.statusCode;
  return err instanceof SyntaxError && typeof status === "number";
}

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
