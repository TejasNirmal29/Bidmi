import { Response } from "express";

interface SuccessResponse<T> {
  success: true;
  data: T;
  message: string;
}

interface ErrorResponse {
  success: false;
  message: string;
  details?: unknown;
}

class HttpResponse {
  public static ok<T>(res: Response, data: T, message: string): void {
    const response: SuccessResponse<T> = {
      success: true,
      message,
      data,
    };
    res.status(200).json(response);
  }

  public static created<T>(
    res: Response,
    data: T,
    message = "Created successfully",
  ): void {
    const response: SuccessResponse<T> = {
      success: true,
      message,
      data,
    };
    res.status(201).json(response);
  }

  public static badRequest(
    res: Response,
    message: string,
    details: unknown = null,
  ): void {
    const response: ErrorResponse = {
      success: false,
      message,
      ...(details != null ? { details } : {}),
    };
    res.status(400).json(response);
  }

  public static unauthorized(
    res: Response,
    message = "Unauthorized, access denied!",
  ): void {
    const response: ErrorResponse = {
      success: false,
      message,
    };
    res.status(401).json(response);
  }

  public static forbidden(res: Response, message = "Forbidden"): void {
    const response: ErrorResponse = {
      success: false,
      message,
    };
    res.status(403).json(response);
  }

  public static notFound(res: Response, message = "Resource not found"): void {
    const response: ErrorResponse = {
      success: false,
      message,
    };
    res.status(404).json(response);
  }

  public static conflict(res: Response, message: string): void {
    const response: ErrorResponse = {
      success: false,
      message,
    };
    res.status(409).json(response);
  }

  public static internalServerError(
    res: Response,
    message: string,
    details: unknown = null,
  ): void {
    const response: ErrorResponse = {
      success: false,
      message,
      ...(details != null ? { details } : {}),
    };
    res.status(500).json(response);
  }
}

export default HttpResponse;
