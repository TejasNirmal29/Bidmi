import { Request, Response, NextFunction } from "express";
import {
  authenticateAccessToken,
  AuthTokenError,
} from "@/lib/auth-token.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";

// ─── Augment Express Request ──────────────────────────────────────────────────

declare global {
  namespace Express {
    interface Request {
      user: JWTPayload;
    }
  }
}

export interface AuthRequest extends Request {
  user: JWTPayload;
}

// ─── authenticate ─────────────────────────────────────────────────────────────

export const authenticate = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({ success: false, message: "Unauthorized: No token provided" });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ success: false, message: "Unauthorized: No token provided" });
    return;
  }

  try {
    (req as AuthRequest).user = await authenticateAccessToken(token);
    next();
  } catch (err) {
    if (err instanceof AuthTokenError) {
      res.status(401).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
};

/** Accepts Bearer header or ?access_token= for browser file links (img, anchor). */
export const authenticateFileAccess = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const headerToken = req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.slice(7).trim()
    : null;
  const queryToken =
    typeof req.query.access_token === "string"
      ? req.query.access_token.trim()
      : null;
  const token = headerToken || queryToken;
  if (queryToken) {
    delete req.query.access_token;
  }

  if (!token) {
    res.status(401).json({ success: false, message: "Unauthorized: No token provided" });
    return;
  }

  try {
    (req as AuthRequest).user = await authenticateAccessToken(token);
    next();
  } catch (err) {
    if (err instanceof AuthTokenError) {
      res.status(401).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
};

// ─── requireBuyer ─────────────────────────────────────────────────────────────
// Allows both regular buyers and admins (actorType is always "BUYER" for both).

export const requireBuyer = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const user = (req as AuthRequest).user;

  if (!user) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }

  if (user.actorType !== "BUYER") {
    res.status(403).json({ success: false, message: "Forbidden: Buyer access required" });
    return;
  }

  next();
};

// ─── requirePermission ────────────────────────────────────────────────────────
// requirePermission("PROCUREMENT_ADMIN")  → admins only
// requirePermission("PROCUREMENT_STAFF")  → staff + admins (admin always passes)
// requirePermission("VIEWER")             → all buyer permission levels

export const requirePermission =
  (...permissions: string[]) =>
  (req: Request, res: Response, next: NextFunction): void => {
    const user = (req as AuthRequest).user;

    if (!user) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }

    // PROCUREMENT_ADMIN always passes regardless of what permission is required
    if (user.buyerPermission === "PROCUREMENT_ADMIN") {
      next();
      return;
    }

    if (!permissions.includes(user.buyerPermission ?? "")) {
      res.status(403).json({ success: false, message: "Forbidden: Insufficient permission level" });
      return;
    }

    next();
  };

// ─── requireAdmin ─────────────────────────────────────────────────────────────
// Shorthand for routes that only PROCUREMENT_ADMIN buyers may access.

export const requireAdmin = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const user = (req as AuthRequest).user;

  if (!user) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }

  if (user.actorType !== "BUYER" || !user.isSystemAdmin) {
    res.status(403).json({ success: false, message: "Forbidden: Admin access required" });
    return;
  }

  next();
};

// ─── requireVendor ────────────────────────────────────────────────────────────

export const requireVendor = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const user = (req as AuthRequest).user;

  if (!user) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }

  if (user.actorType !== "VENDOR") {
    res.status(403).json({ success: false, message: "Forbidden: Vendor access required" });
    return;
  }

  if (!user.vendorId) {
    res.status(403).json({ success: false, message: "Forbidden: No vendor linked to this account" });
    return;
  }

  next();
};
