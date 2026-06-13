import { Request, Response, NextFunction } from "express";
import JWTService, {
  TokenExpiredAuthError,
  TokenInvalidAuthError,
} from "@/lib/jwt.mts";
import { authRepository } from "@/modules/auth/repository.mts";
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

  let decoded: JWTPayload;
  try {
    decoded = JWTService.verifyAccessToken(token);
  } catch (err) {
    if (err instanceof TokenExpiredAuthError) {
      res.status(401).json({ success: false, message: "Unauthorized: Token has expired" });
      return;
    }
    if (err instanceof TokenInvalidAuthError) {
      res.status(401).json({ success: false, message: "Unauthorized: Invalid token" });
      return;
    }
    next(err);
    return;
  }

  if (!decoded.sub || !decoded.actorType || typeof decoded.tokenVersion !== "number") {
    res.status(401).json({ success: false, message: "Unauthorized: Malformed token payload" });
    return;
  }

  let dbTokenVersion: number | null = null;
  try {
    dbTokenVersion = await authRepository.getTokenVersion(decoded.sub);
  } catch (err) {
    next(err);
    return;
  }

  if (dbTokenVersion === null || dbTokenVersion !== decoded.tokenVersion) {
    res.status(401).json({
      success: false,
      message: "Unauthorized: Session expired or revoked. Please log in again.",
    });
    return;
  }

  (req as AuthRequest).user = decoded;
  next();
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
