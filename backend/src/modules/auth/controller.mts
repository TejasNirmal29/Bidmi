import { Request, Response } from "express";
import { authService } from "./service.mts";
import { authRepository } from "./repository.mts";
import HttpResponse from "@/utils/response.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";
import asyncHandler from "@/lib/asyncHandler.mts";

function getMeta(req: Request) {
  return {
    ip: (req.ip ?? req.socket?.remoteAddress) as string | undefined,
    ua: req.headers["user-agent"] as string | undefined,
  };
}

function getAuthUser(req: Request) {
  return (req as AuthRequest).user;
}

class AuthController {
  buyerLogin = asyncHandler(async (req: Request, res: Response) => {
    const result = await authService.buyerLogin(req.body, getMeta(req));
    HttpResponse.ok(res, result, "Login successful");
  });

  vendorLogin = asyncHandler(async (req: Request, res: Response) => {
    const result = await authService.vendorLogin(req.body, getMeta(req));
    HttpResponse.ok(res, result, "Login successful");
  });

  adminLogin = asyncHandler(async (req: Request, res: Response) => {
    const result = await authService.adminLogin(req.body, getMeta(req));
    HttpResponse.ok(res, result, "Admin login successful");
  });

  refreshToken = asyncHandler(async (req: Request, res: Response) => {
    const result = await authService.refreshToken(req.body, getMeta(req));
    HttpResponse.ok(res, result, "Token refreshed successfully");
  });

  forgotPassword = asyncHandler(async (req: Request, res: Response) => {
    await authService.forgotPassword(req.body, getMeta(req));
    HttpResponse.ok(
      res,
      null,
      "If the account exists, recovery instructions have been successfully dispatched.",
    );
  });

  resetPassword = asyncHandler(async (req: Request, res: Response) => {
    await authService.resetPassword(req.body, getMeta(req));
    HttpResponse.ok(res, null, "Password reset successfully");
  });

  // FIXED: Synchronized matching configuration arguments with updated service tier signatures
  changePassword = asyncHandler(async (req: Request, res: Response) => {
    const user = getAuthUser(req);
    if (!user.sessionId) throw new AppError("Session not found", 400);

    await authService.changePassword(
      user.sub,
      user.actorType,
      req.body,
      user.sessionId,
      getMeta(req),
    );
    HttpResponse.ok(res, null, "Password updated successfully");
  });

  // FIXED: Passed clear explicit parameters targeting exact session records
  logout = asyncHandler(async (req: Request, res: Response) => {
    const user = getAuthUser(req);
    const bodyParam = req.body as { sessionId?: string };
    const targetSession = user.sessionId ?? bodyParam.sessionId;

    if (!targetSession) throw new AppError("Session not found", 400);

    await authService.logout(
      targetSession,
      user.sub,
      user.actorType,
      getMeta(req),
    );
    HttpResponse.ok(res, null, "Logged out successfully");
  });

  // FIXED: Synced argument structures completely
  logoutAllDevices = asyncHandler(async (req: Request, res: Response) => {
    const user = getAuthUser(req);
    await authService.logoutAllDevices(user.sub, user.actorType, getMeta(req));
    HttpResponse.ok(
      res,
      null,
      "All device environments successfully terminated",
    );
  });

  me = asyncHandler(async (req: Request, res: Response) => {
    const user = getAuthUser(req);

    if (user.actorType === "VENDOR") {
      const vendorUser = await authRepository.findVendorUserById(user.sub);
      if (!vendorUser)
        throw new AppError("User profile context not found", 404);

      return HttpResponse.ok(
        res,
        {
          id: vendorUser.id,
          email: vendorUser.email,
          name: vendorUser.name,
          role: vendorUser.role,
          actorType: user.actorType,
          vendorId: user.vendorId,
          vendor: vendorUser.vendorMembership?.vendor ?? null,
          avatarUrl: vendorUser.avatarUrl,
          jobTitle: vendorUser.jobTitle,
        },
        "Profile fetched",
      );
    }

    const buyerUser = await authRepository.findUserById(user.sub);
    if (!buyerUser) throw new AppError("User profile context not found", 404);

    return HttpResponse.ok(
      res,
      {
        id: buyerUser.id,
        email: buyerUser.email,
        name: buyerUser.name,
        role: buyerUser.role,
        actorType: user.actorType,
        buyerPermission: buyerUser.buyerPermission,
        isSystemAdmin: user.isSystemAdmin,
        superAdminLevel: user.superAdminLevel ?? null,
        avatarUrl: buyerUser.avatarUrl,
        jobTitle: buyerUser.jobTitle,
        phone: buyerUser.phone,
        lastLoginAt: buyerUser.lastLoginAt,
      },
      "Profile fetched",
    );
  });
}

export const authController = new AuthController();
