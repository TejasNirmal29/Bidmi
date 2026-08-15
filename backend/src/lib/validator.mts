import { Request, Response, NextFunction } from "express";
import { ZodType } from "zod";

declare global {
  namespace Express {
    interface Request {
      parsedQuery?: unknown;
      parsedParams?: unknown;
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
        if (Array.isArray(result)) {
          req.body = result;
        } else {
          req.body = result as Record<string, unknown>;
        }
      } else if (source === "query") {
        req.parsedQuery = result as T;
      } else if (source === "params") {
        req.parsedParams = result as T;
      }

      next();
    } catch (error) {
      next(error);
    }
  };
