import type { NextFunction, Request, Response } from "express";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";

export function isPlatformBillingAdministrator(actor: AuthRequest["user"] | undefined): boolean {
  return actor?.role === "PLATFORM_SUPER_ADMIN" && actor.organizationId == null;
}

export function requirePlatformBillingAdministrator(req: Request, res: Response, next: NextFunction): void {
  const actor = (req as AuthRequest).user;
  if (!actor) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }
  if (!isPlatformBillingAdministrator(actor)) {
    res.status(403).json({ success: false, message: "Forbidden: Platform billing access required" });
    return;
  }
  next();
}
