import fs from "fs";
import { Request, Response, NextFunction } from "express";
import { ZodType, ZodError, z } from "zod";

declare global {
  namespace Express {
    interface Request {
      parsedQuery?: any;
      parsedParams?: any;
    }
  }
}

export const validate =
  <T,>(schema: ZodType<T>, source: "body" | "query" | "params" = "body") =>
  (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const input = req[source];
      const result = schema.parse(input);

      if (source === "body") {
        const preserveFields = {
          gstImageUrl: (req.body as Record<string, unknown>).gstImageUrl,
        }
        if (Array.isArray(result)) {
          req.body = result;
        } else {
          req.body = {
            ...(result as Record<string, unknown>),
            ...preserveFields,
          };
        }
      } else if (source === "query") {
        req.parsedQuery = result as T;
      } else if (source === "params") {
        req.parsedParams = result as T;
      }

      next();
    } catch (error) {
      if (error instanceof ZodError) {
        if (req.file?.path) {
          fs.unlink(req.file.path, () => {});
        }
      }
      next(error);
    }
  };
