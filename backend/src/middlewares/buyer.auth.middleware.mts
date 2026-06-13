import { Request, Response, NextFunction } from "express";
import type { AuthRequest } from "./authMiddleware.mts";

/**
 * requireBuyer — use after `authenticate`.
 */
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
    res.status(403).json({
      success: false,
      message: "Forbidden: Buyer access required",
    });
    return;
  }

  next();
};

/**
 * requirePermission — checks BuyerPermission level.
 * requirePermission("PROCUREMENT_ADMIN") only allows admins.
 * requirePermission("PROCUREMENT_STAFF") allows staff AND admins.
 */
export const requirePermission =
  (...permissions: string[]) =>
  (req: Request, res: Response, next: NextFunction): void => {
    const user = (req as AuthRequest).user;

    if (!user) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }

    // PROCUREMENT_ADMIN always passes
    if (user.buyerPermission === "PROCUREMENT_ADMIN") {
      next();
      return;
    }

    if (!permissions.includes(user.buyerPermission ?? "")) {
      res.status(403).json({
        success: false,
        message: "Forbidden: Insufficient permission level",
      });
      return;
    }

    next();
  };