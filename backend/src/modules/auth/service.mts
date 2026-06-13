import crypto from "crypto";
import { VendorStatus } from "@prisma/client";
import { authRepository } from "./repository.mts";
import AuditService from "@/utils/audit.service.mts";
import type {
  BuyerLoginDto,
  VendorLoginDto,
  ForgotPasswordDto,
  RefreshTokenDto,
  ResetPasswordDto,
  ChangePasswordDto,
} from "./dto/index.mts";
import type {
  AuthTokens,
  JWTPayload,
  PasswordResetTokenPayload,
} from "./interface.mts";
import JWTService from "@/lib/jwt.mts";
import PasswordService from "@/lib/brcypt.mts";
import MailService from "@/utils/mailer.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { AUDIT } from "@/constants/main.mts";

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

async function issueAuthTokens(
  userId: string,
  payload: Omit<JWTPayload, "sessionId">,
  meta: { ip?: string; ua?: string },
): Promise<AuthTokens> {
  const placeholderHash = hashToken(crypto.randomBytes(48).toString("hex"));
  const sessionId = await authRepository.createSession(
    userId,
    placeholderHash,
    meta.ip,
    meta.ua,
  );

  const tokens = buildTokens(payload, sessionId);
  await authRepository.setSessionTokenHash(
    sessionId,
    hashToken(tokens.refreshToken),
  );

  return tokens;
}

function buildTokens(
  payload: Omit<JWTPayload, "sessionId">,
  sessionId: string,
): AuthTokens {
  const finalPayload: JWTPayload = { ...payload, sessionId };
  const accessToken = JWTService.signAccessToken(finalPayload);
  const refreshToken = JWTService.signRefreshToken({
    sub: payload.sub,
    sessionId,
    type: "refresh",
  });

  return {
    accessToken,
    refreshToken,
    expiresIn: JWTService.accessTokenExpirySeconds,
  };
}

class AuthService {
  async buyerLogin(dto: BuyerLoginDto, meta: { ip?: string; ua?: string }) {
    const user = await authRepository.findBuyerByEmail(dto.email);
    const passwordOk = user
      ? await PasswordService.compare(dto.password, user.passwordHash)
      : false;

    if (!user || !passwordOk)
      throw new AppError("Invalid email or password", 401);
    if (!user.isActive) throw new AppError("Account is deactivated", 403);

    const payload: Omit<JWTPayload, "sessionId"> = {
      sub: user.id,
      email: user.email,
      name: user.name,
      actorType: "BUYER",
      role: user.role,
      buyerPermission: user.buyerPermission,
      tokenVersion: user.tokenVersion,
      isSystemAdmin: user.buyerPermission === "PROCUREMENT_ADMIN",
      superAdminLevel:
        user.buyerPermission === "PROCUREMENT_ADMIN"
          ? "PROCUREMENT_ADMIN"
          : null,
    };

    const tokens = await issueAuthTokens(user.id, payload, meta);
    void authRepository.updateLastLogin(user.id);

    void AuditService.log({
      action: AUDIT.USER_LOGIN,
      entityType: "User",
      entityId: user.id,
      performedByUserId: user.id,
      description: `${user.name} logged in`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });

    return {
      tokens,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    };
  }

  async vendorLogin(dto: VendorLoginDto, meta: { ip?: string; ua?: string }) {
    const user = await authRepository.findVendorByEmail(dto.email);
    const passwordOk = user
      ? await PasswordService.compare(dto.password, user.passwordHash)
      : false;

    if (!user || !passwordOk)
      throw new AppError("Invalid email or password", 401);
    if (!user.isActive) throw new AppError("Account is deactivated", 403);
    if (!user.vendorMembership)
      throw new AppError("No vendor company linked.", 403);

    const { vendor } = user.vendorMembership;
    if (vendor.status !== VendorStatus.ACTIVE)
      throw new AppError("Vendor company status inactive", 403);

    const payload: Omit<JWTPayload, "sessionId"> = {
      sub: user.id,
      email: user.email,
      name: user.name,
      actorType: "VENDOR",
      role: user.role,
      vendorId: vendor.id,
      tokenVersion: user.tokenVersion,
      isSystemAdmin: false,
      superAdminLevel: null,
    };

    const tokens = await issueAuthTokens(user.id, payload, meta);
    void authRepository.updateLastLogin(user.id);

    void AuditService.log({
      action: AUDIT.USER_LOGIN,
      entityType: "User",
      entityId: user.id,
      performedByUserId: user.id,
      vendorId: vendor.id,
      description: `${user.name} logged in (vendor)`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });

    return {
      tokens,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        vendorId: vendor.id,
      },
    };
  }

  async adminLogin(dto: BuyerLoginDto, meta: { ip?: string; ua?: string }) {
    const user = await authRepository.findAdminByEmail(dto.email);
    const passwordOk = user
      ? await PasswordService.compare(dto.password, user.passwordHash)
      : false;

    if (!user || !passwordOk)
      throw new AppError("Invalid admin credentials", 401);
    if (!user.isActive) throw new AppError("Account is deactivated", 403);

    const payload: Omit<JWTPayload, "sessionId"> = {
      sub: user.id,
      email: user.email,
      name: user.name,
      actorType: "BUYER",
      role: user.role,
      buyerPermission: user.buyerPermission,
      tokenVersion: user.tokenVersion,
      isSystemAdmin: true,
      superAdminLevel: "PROCUREMENT_ADMIN",
    };

    const tokens = await issueAuthTokens(user.id, payload, meta);
    void authRepository.updateLastLogin(user.id);

    void AuditService.log({
      action: AUDIT.USER_LOGIN,
      entityType: "User",
      entityId: user.id,
      performedByUserId: user.id,
      description: `${user.name} logged in (admin)`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });

    return {
      tokens,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    };
  }

  async refreshToken(
    dto: RefreshTokenDto,
    meta: { ip?: string; ua?: string },
  ): Promise<AuthTokens> {
    let decoded: { sub: string; sessionId: string };
    try {
      decoded = JWTService.verifyRefreshToken(dto.refreshToken);
    } catch {
      throw new AppError("Invalid refresh token signature context", 401);
    }

    const session = await authRepository.findSessionById(decoded.sessionId);
    const tokenHash = hashToken(dto.refreshToken);

    if (
      !session ||
      session.userId !== decoded.sub ||
      session.tokenHash !== tokenHash ||
      session.expiresAt < new Date()
    ) {
      if (session) void authRepository.deleteSession(session.id);
      throw new AppError("Session context has expired", 401);
    }

    const currentVersion = await authRepository.getTokenVersion(decoded.sub);
    if (currentVersion === null)
      throw new AppError("Identity payload detached", 401);

    let payload: Omit<JWTPayload, "sessionId">;
    let actorName = "";
    let actorType: "BUYER" | "VENDOR" = "BUYER";
    let vendorId: string | undefined;

    const buyer = await authRepository.findUserById(decoded.sub);
    if (buyer) {
      actorName = buyer.name;
      payload = {
        sub: decoded.sub,
        email: buyer.email,
        name: buyer.name,
        actorType: "BUYER",
        role: buyer.role,
        buyerPermission: buyer.buyerPermission,
        tokenVersion: currentVersion,
        isSystemAdmin: buyer.buyerPermission === "PROCUREMENT_ADMIN",
        superAdminLevel:
          buyer.buyerPermission === "PROCUREMENT_ADMIN"
            ? "PROCUREMENT_ADMIN"
            : null,
      };
    } else {
      const vendor = await authRepository.findVendorUserById(decoded.sub);
      if (!vendor || !vendor.vendorMembership)
        throw new AppError("Identity payload detached", 401);
      actorName = vendor.name;
      actorType = "VENDOR";
      vendorId = vendor.vendorMembership.vendorId;
      payload = {
        sub: decoded.sub,
        email: vendor.email,
        name: vendor.name,
        actorType: "VENDOR",
        role: vendor.role,
        vendorId,
        tokenVersion: currentVersion,
        isSystemAdmin: false,
        superAdminLevel: null,
      };
    }

    const tokens = buildTokens(payload, session.id);
    await authRepository.rotateSession(
      session.id,
      hashToken(tokens.refreshToken),
      meta.ip,
      meta.ua,
    );

    void AuditService.log({
      action: AUDIT.TOKEN_REFRESHED,
      entityType: "User",
      entityId: decoded.sub,
      performedByUserId: decoded.sub,
      vendorId,
      description: `${actorName} refreshed token (${actorType})`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });

    return tokens;
  }

  async forgotPassword(
    dto: ForgotPasswordDto,
    meta: { ip?: string; ua?: string },
  ): Promise<void> {
    let identity: {
      id: string;
      email: string;
      name: string;
      type: "BUYER" | "VENDOR";
    } | null = null;

    const buyer = await authRepository.findBuyerByEmail(dto.email);
    if (buyer) {
      identity = {
        id: buyer.id,
        email: buyer.email,
        name: buyer.name,
        type: "BUYER",
      };
    } else {
      const vendor = await authRepository.findVendorByEmail(dto.email);
      if (vendor)
        identity = {
          id: vendor.id,
          email: vendor.email,
          name: vendor.name,
          type: "VENDOR",
        };
    }

    if (!identity) return;

    const token = JWTService.signPasswordResetToken({
      userId: identity.id,
      email: identity.email,
      actorType: identity.type,
    });

    const frontendUrl = (
      process.env.FRONTEND_URL ?? "http://localhost:5173"
    ).replace(/\/$/, "");
    const resetUrl = `${frontendUrl}/reset-password?token=${encodeURIComponent(token)}`;

    void MailService.sendPasswordResetEmail({
      to: identity.email,
      name: identity.name,
      resetUrl,
      expiresInMinutes: Math.floor(JWTService.resetTokenExpirySeconds / 60),
    });

    void AuditService.log({
      action: AUDIT.PASSWORD_RESET_REQUESTED,
      entityType: "User",
      entityId: identity.id,
      performedByUserId: identity.id,
      description: `Password reset requested for ${identity.email}`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });
  }

  async resetPassword(
    dto: ResetPasswordDto,
    meta: { ip?: string },
  ): Promise<void> {
    let decoded: PasswordResetTokenPayload;
    try {
      decoded = JWTService.verifyPasswordResetToken(dto.token);
    } catch {
      throw new AppError("Expired or deformed security token payload", 400);
    }

    const hashed = await PasswordService.hash(dto.password);
    await authRepository.updatePassword(decoded.sub, hashed);
    await authRepository.incrementTokenVersion(decoded.sub);
    await authRepository.deleteAllSessions(decoded.sub);

    void AuditService.log({
      action: AUDIT.PASSWORD_RESET_COMPLETED,
      entityType: "User",
      entityId: decoded.sub,
      performedByUserId: decoded.sub,
      description: `Password reset completed for ${decoded.email}`,
      ipAddress: meta.ip,
    });
  }

  async changePassword(
    userId: string,
    actorType: "BUYER" | "VENDOR",
    dto: ChangePasswordDto,
    currentSessionId: string,
    meta: { ip?: string; ua?: string },
  ): Promise<void> {
    const user =
      actorType === "BUYER"
        ? await authRepository.findUserById(userId)
        : await authRepository.findVendorUserById(userId);
    if (!user) throw new AppError("Identity trace not found", 401);

    const match = await PasswordService.compare(
      dto.currentPassword,
      user.passwordHash,
    );
    if (!match) throw new AppError("Invalid current password verified", 401);

    const hashed = await PasswordService.hash(dto.newPassword);
    await authRepository.updatePassword(userId, hashed);
    await authRepository.incrementTokenVersion(userId);
    await authRepository.deleteAllSessionsExcept(userId, currentSessionId);

    void AuditService.log({
      action: AUDIT.PASSWORD_CHANGED,
      entityType: "User",
      entityId: userId,
      performedByUserId: userId,
      description: `${user.name} changed password`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });
  }

  async logout(
    sessionId: string,
    userId: string,
    actorType: "BUYER" | "VENDOR",
    meta: { ip?: string },
  ): Promise<void> {
    const user =
      actorType === "BUYER"
        ? await authRepository.findUserById(userId)
        : await authRepository.findVendorUserById(userId);
    await authRepository.deleteSession(sessionId);

    void AuditService.log({
      action: AUDIT.USER_LOGOUT,
      entityType: "User",
      entityId: userId,
      performedByUserId: userId,
      description: `${user?.name ?? "User"} logged out`,
      ipAddress: meta.ip,
    });
  }

  async logoutAllDevices(
    userId: string,
    actorType: "BUYER" | "VENDOR",
    meta: { ip?: string; ua?: string },
  ): Promise<void> {
    const user =
      actorType === "BUYER"
        ? await authRepository.findUserById(userId)
        : await authRepository.findVendorUserById(userId);
    await authRepository.deleteAllSessions(userId);
    await authRepository.incrementTokenVersion(userId);

    void AuditService.log({
      action: AUDIT.USER_LOGOUT_ALL,
      entityType: "User",
      entityId: userId,
      performedByUserId: userId,
      description: `${user?.name ?? "User"} logged out from all devices`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });
  }
}

export const authService = new AuthService();
