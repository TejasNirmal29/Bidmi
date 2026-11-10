import { Request, Response } from "express";
import { authService } from "./service.mts";
import { authRepository } from "./repository.mts";
import { buildBuyerTeamExport } from "@/modules/platform-export.mts";
import { sendExcelAttachment } from "@/utils/exportFormat.mts";
import HttpResponse from "@/utils/response.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import asyncHandler from "@/lib/asyncHandler.mts";
import { resolveOrgPlanContext } from "@/lib/orgContext.mts";
import { customerRegistrationService } from "./customer-registration.mts";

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
  startCustomerRegistration = asyncHandler(async (req: Request, res: Response) => {
    const result = await customerRegistrationService.start(req.body);
    HttpResponse.ok(res, result, result.message);
  });

  resendCustomerRegistration = asyncHandler(async (req: Request, res: Response) => {
    const result = await customerRegistrationService.resend(req.body.email);
    HttpResponse.ok(res, result, result.message);
  });

  verifyCustomerRegistration = asyncHandler(async (req: Request, res: Response) => {
    const result = await customerRegistrationService.verify(req.body.token);
    HttpResponse.ok(res, result, result.message);
  });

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

  platformLogin = asyncHandler(async (req: Request, res: Response) => {
    const result = await authService.platformLogin(req.body, getMeta(req));
    HttpResponse.ok(res, result, "Platform login successful");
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

    if (user.actorType === "PLATFORM") {
      const platformUser = await authRepository.findUserById(user.sub);
      if (!platformUser)
        throw new AppError("User profile context not found", 404);
      const mfaStatus = await authService.getMfaStatus(user.sub, user.actorType);
      return HttpResponse.ok(
        res,
        {
          id: platformUser.id,
          email: platformUser.email,
          name: platformUser.name,
          role: platformUser.role,
          actorType: "PLATFORM",
          isSystemAdmin: true,
          organizationId: null,
          planCode: null,
          features: null,
          mfaEnabled: platformUser.mfaEnabled,
          mfaEnforced: false,
          mfaVerifiedAt: mfaStatus.mfaVerifiedAt,
          backupCodesRemaining: mfaStatus.backupCodesRemaining,
        },
        "Profile fetched",
      );
    }

    if (user.actorType === "VENDOR") {
      const vendorUser = await authRepository.findVendorUserById(user.sub);
      if (!vendorUser)
        throw new AppError("User profile context not found", 404);

      const mfaStatus = await authService.getMfaStatus(user.sub, user.actorType);
      const plan = await resolveOrgPlanContext(user.organizationId ?? null);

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
          isIravyaProcurementOnly: vendorUser.vendorMembership?.vendor?.isIravyaProcurementOnly ?? false,
          avatarUrl: vendorUser.avatarUrl,
          jobTitle: vendorUser.jobTitle,
          organizationId: plan.organizationId,
          organizationName: plan.organizationName,
          organizationSlug: plan.organizationSlug,
          companyName: plan.companyName,
          companyWebsite: plan.companyWebsite,
          planCode: plan.planCode,
          features: plan.features,
          billingEnforced: plan.billingEnforced,
          hasBillingAccess: plan.hasBillingAccess,
          organizationStatus: plan.organizationStatus,
          mfaEnabled: vendorUser.mfaEnabled,
          mfaEnforced: mfaStatus.enforced,
          mfaVerifiedAt: mfaStatus.mfaVerifiedAt,
          backupCodesRemaining: mfaStatus.backupCodesRemaining,
        },
        "Profile fetched",
      );
    }

    const buyerUser = await authRepository.findUserById(user.sub);
    if (!buyerUser) throw new AppError("User profile context not found", 404);

    const mfaStatus = await authService.getMfaStatus(user.sub, user.actorType);
    const plan = await resolveOrgPlanContext(user.organizationId ?? null);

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
        organizationId: plan.organizationId,
        organizationName: plan.organizationName,
        organizationSlug: plan.organizationSlug,
        companyName: plan.companyName,
        companyWebsite: plan.companyWebsite,
        planCode: plan.planCode,
        features: plan.features,
        billingEnforced: plan.billingEnforced,
        hasBillingAccess: plan.hasBillingAccess,
        organizationStatus: plan.organizationStatus,
        mfaEnabled: buyerUser.mfaEnabled,
        mfaEnforced: mfaStatus.enforced,
        mfaVerifiedAt: mfaStatus.mfaVerifiedAt,
        backupCodesRemaining: mfaStatus.backupCodesRemaining,
      },
      "Profile fetched",
    );
  });

  buyerTeam = asyncHandler(async (req: Request, res: Response) => {
    const team = await authService.listBuyerTeam();
    HttpResponse.ok(res, team, "Buyer team fetched");
  });

  exportBuyerTeam = asyncHandler(async (req: Request, res: Response) => {
    const user = getAuthUser(req);
    const buffer = await buildBuyerTeamExport(user as JWTPayload);
    const stamp = new Date().toISOString().slice(0, 10);
    sendExcelAttachment(res, buffer, `bidmi-buyer-team-${stamp}.xlsx`);
  });

  createBuyerTeamMember = asyncHandler(async (req: Request, res: Response) => {
    const user = getAuthUser(req);
    const member = await authService.createBuyerTeamMember(
      req.body,
      getMeta(req),
      user.sub,
    );
    HttpResponse.created(res, member, "Team member invited successfully");
  });

  updateBuyerTeamPermission = asyncHandler(
    async (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const buyerId = req.params.id as string;

      await authService.updateBuyerTeamPermission(
        buyerId,
        req.body,
        getMeta(req),
        user.sub,
      );
      HttpResponse.ok(res, null, "Buyer permission updated successfully");
    },
  );

  updateBuyerTeamMember = asyncHandler(async (req: Request, res: Response) => {
    const user = getAuthUser(req);
    const buyerId = req.params.id as string;
    const member = await authService.updateBuyerTeamMember(
      buyerId,
      req.body,
      getMeta(req),
      user.sub,
    );
    HttpResponse.ok(res, member, "Team member updated successfully");
  });

  sendBuyerTeamPasswordReset = asyncHandler(
    async (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const buyerId = req.params.id as string;

      await authService.sendBuyerTeamPasswordResetLink(
        buyerId,
        getMeta(req),
        user.sub,
      );
      HttpResponse.ok(res, null, "Password reset link sent successfully");
    },
  );

  deactivateBuyerTeamMember = asyncHandler(
    async (req: Request, res: Response) => {
      const user = getAuthUser(req);
      const buyerId = req.params.id as string;
      const member = await authService.deactivateBuyerTeamMember(
        buyerId,
        getMeta(req),
        user.sub,
      );
      HttpResponse.ok(res, member, "Team member removed successfully");
    },
  );

  getMfaStatus = asyncHandler(async (req: Request, res: Response) => {
    const user = getAuthUser(req);
    const status = await authService.getMfaStatus(user.sub, user.actorType);
    HttpResponse.ok(res, status, "MFA status fetched");
  });

  getMfaPolicy = asyncHandler(async (req: Request, res: Response) => {
    const policy = await authService.getMfaPolicy();
    HttpResponse.ok(res, policy, "MFA policy fetched");
  });

  updateMfaPolicy = asyncHandler(async (req: Request, res: Response) => {
    const user = getAuthUser(req);
    const policy = await authService.updateMfaPolicy(
      req.body,
      user.sub,
      getMeta(req),
    );
    HttpResponse.ok(res, policy, "MFA policy updated");
  });

  initMfaSetup = asyncHandler(async (req: Request, res: Response) => {
    const user = getAuthUser(req);
    const body = req.body as { mfaToken?: string };
    const setup = await authService.initMfaSetup({
      mfaToken: body.mfaToken,
      userId: body.mfaToken ? undefined : user.sub,
      actorType: user.actorType,
    });
    HttpResponse.ok(res, setup, "MFA setup initialized");
  });

  initMfaSetupPublic = asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as { mfaToken: string };
    const setup = await authService.initMfaSetup({ mfaToken: body.mfaToken });
    HttpResponse.ok(res, setup, "MFA setup initialized");
  });

  confirmMfaSetup = asyncHandler(async (req: Request, res: Response) => {
    const user = getAuthUser(req);
    const body = req.body as { mfaToken?: string; code: string };
    const result = await authService.confirmMfaSetup(body, getMeta(req), {
      userId: body.mfaToken ? undefined : user.sub,
      actorType: user.actorType,
    });
    HttpResponse.ok(res, result, "MFA enabled successfully");
  });

  confirmMfaSetupPublic = asyncHandler(async (req: Request, res: Response) => {
    const result = await authService.confirmMfaSetup(req.body, getMeta(req), {});
    HttpResponse.ok(res, result, "MFA enabled successfully");
  });

  verifyMfaLogin = asyncHandler(async (req: Request, res: Response) => {
    const result = await authService.verifyMfaLogin(req.body, getMeta(req));
    HttpResponse.ok(res, result, "Login successful");
  });

  disableMfa = asyncHandler(async (req: Request, res: Response) => {
    const user = getAuthUser(req);
    await authService.disableMfa(user.sub, user.actorType, req.body, getMeta(req));
    HttpResponse.ok(res, null, "MFA disabled successfully");
  });

  regenerateMfaBackupCodes = asyncHandler(async (req: Request, res: Response) => {
    const user = getAuthUser(req);
    const result = await authService.regenerateMfaBackupCodes(
      user.sub,
      req.body,
      getMeta(req),
    );
    HttpResponse.ok(res, result, "Backup codes regenerated");
  });
}

export const authController = new AuthController();
