import { Request, Response, NextFunction } from "express";
import {
  authenticateAccessToken,
  AuthTokenError,
} from "@/lib/auth-token.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { resolveOrgPlanContext } from "@/lib/orgContext.mts";
import { runWithOrganization } from "@/lib/orgAls.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { assertFeature, type PlanFeatureKey } from "@/lib/planLimits.mts";
import { isAvailableWithoutEntitlement } from "@/lib/billing-access-route.mts";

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
    const user = await authenticateAccessToken(token);
    const ctx = await resolveOrgPlanContext(user.organizationId ?? null);
    if (ctx.billingEnforced && !ctx.hasBillingAccess && !isAvailableWithoutEntitlement(req)) {
      res.status(402).json({ success: false, message: "An active subscription or approved trial is required to access this feature." });
      return;
    }
    (req as AuthRequest).user = {
      ...user,
      organizationId: ctx.organizationId,
      planCode: ctx.planCode,
      features: ctx.features,
      billingEnforced: ctx.billingEnforced,
      hasBillingAccess: ctx.hasBillingAccess,
      organizationStatus: ctx.organizationStatus,
    };
    runWithOrganization(ctx.organizationId, () => next());
  } catch (err) {
    if (err instanceof AuthTokenError) {
      res.status(401).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
};

/** Accepts Bearer header only (no access_token query — prevents Referer leakage). */
export const authenticateFileAccess = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const token = req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.slice(7).trim()
    : null;

  if (!token) {
    res.status(401).json({ success: false, message: "Unauthorized: No token provided" });
    return;
  }

  try {
    const user = await authenticateAccessToken(token);
    const ctx = await resolveOrgPlanContext(user.organizationId ?? null);
    if (ctx.billingEnforced && !ctx.hasBillingAccess && !isAvailableWithoutEntitlement(req)) {
      res.status(402).json({ success: false, message: "An active subscription or approved trial is required to access this feature." });
      return;
    }
    (req as AuthRequest).user = {
      ...user,
      organizationId: ctx.organizationId,
      planCode: ctx.planCode,
      features: ctx.features,
      billingEnforced: ctx.billingEnforced,
      hasBillingAccess: ctx.hasBillingAccess,
      organizationStatus: ctx.organizationStatus,
    };
    runWithOrganization(ctx.organizationId, () => next());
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

  try {
    requireOrganizationId(user.organizationId);
  } catch (err) {
    next(err);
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
      const message =
        user.buyerPermission === "VIEWER"
          ? "You have view-only access"
          : "Forbidden: Insufficient permission level";
      res.status(403).json({ success: false, message });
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

  try {
    requireOrganizationId(user.organizationId);
  } catch (err) {
    next(err);
    return;
  }

  next();
};

/** Buyer or vendor (never platform) for shared bid entity reads. */
export const requireBuyerOrVendor = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const user = (req as AuthRequest).user;

  if (!user) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }

  if (user.actorType !== "BUYER" && user.actorType !== "VENDOR") {
    res.status(403).json({
      success: false,
      message: "Forbidden: Buyer or vendor access required",
    });
    return;
  }

  try {
    requireOrganizationId(user.organizationId);
  } catch (err) {
    next(err);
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

  try {
    requireOrganizationId(user.organizationId);
  } catch (err) {
    next(err);
    return;
  }

  next();
};

export const requirePlatform = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const user = (req as AuthRequest).user;
  if (!user) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }
  if (user.role !== "PLATFORM_SUPER_ADMIN" || user.organizationId) {
    res.status(403).json({ success: false, message: "Forbidden: Platform access required" });
    return;
  }
  next();
};

export const requirePlanFeature =
  (feature: PlanFeatureKey) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const user = (req as AuthRequest).user;
    if (!user) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }
    try {
      const orgId = requireOrganizationId(user.organizationId);
      await assertFeature(orgId, feature);
      next();
    } catch (err) {
      next(err instanceof AppError ? err : new AppError("Plan check failed", 403));
    }
  };
