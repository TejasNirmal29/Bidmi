import crypto from "crypto";
import { UserRole } from "@prisma/client";
import { authRepository } from "./repository.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import AuditService from "@/utils/audit.service.mts";
import JWTService, {
  TokenExpiredAuthError,
  TokenInvalidAuthError,
} from "@/lib/jwt.mts";
import PasswordService from "@/lib/brcypt.mts";
import {
  buildOtpAuthUrl,
  buildQrDataUrl,
  decryptSecret,
  encryptSecret,
  generateBackupCodes,
  generateTotpSecret,
  hashBackupCode,
  normalizeBackupCode,
  normalizeTotpCode,
  verifyTotpCode,
} from "@/lib/mfa.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { AUDIT } from "@/constants/main.mts";
import type { ActorType, AuthTokens, JWTPayload } from "./interface.mts";
import type {
  MfaDisableDto,
  MfaPolicyUpdateDto,
  MfaRegenerateBackupCodesDto,
  MfaSetupConfirmDto,
  MfaVerifyDto,
} from "./dto/mfa.dto.mts";

type LoginCompleter = (
  userId: string,
  payload: Omit<JWTPayload, "sessionId">,
  meta: { ip?: string; ua?: string },
  auditDescription: string,
  vendorId?: string,
) => Promise<{ tokens: AuthTokens }>;

class MfaService {
  constructor(private readonly completeLogin: LoginCompleter) {}

  async getStatus(userId: string, actorType: ActorType) {
    const [state, policy] = await Promise.all([
      authRepository.getMfaUserState(userId),
      platformConfigRepository.getMfaPolicy(),
    ]);
    if (!state) throw new AppError("User not found", 404);

    const enforced =
      actorType === "BUYER"
        ? policy.requireMfaBuyers
        : policy.requireMfaVendors;

    const backupCount = Array.isArray(state.mfaBackupCodesHash)
      ? state.mfaBackupCodesHash.length
      : 0;

    return {
      mfaEnabled: state.mfaEnabled,
      mfaVerifiedAt: state.mfaVerifiedAt ?? null,
      enforced,
      backupCodesRemaining: backupCount,
    };
  }

  async getPolicy() {
    return platformConfigRepository.getMfaPolicy();
  }

  async updatePolicy(
    dto: MfaPolicyUpdateDto,
    performedByUserId: string,
    meta: { ip?: string; ua?: string },
  ) {
    const policy = await platformConfigRepository.updateMfaPolicy(dto);

    void AuditService.log({
      action: AUDIT.MFA_POLICY_UPDATED,
      entityType: "PlatformConfig",
      entityId: "1",
      performedByUserId,
      description: `MFA policy updated — buyers: ${dto.requireMfaBuyers}, vendors: ${dto.requireMfaVendors}`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });

    return policy;
  }

  private verifyMfaToken(mfaToken: string) {
    try {
      return JWTService.verifyMfaPendingToken(mfaToken);
    } catch (err) {
      if (
        err instanceof TokenExpiredAuthError ||
        err instanceof TokenInvalidAuthError
      ) {
        throw new AppError("MFA session expired. Please sign in again.", 401);
      }
      throw err;
    }
  }

  private resolveUserId(
    mfaToken: string | undefined,
    userId: string | undefined,
  ): { userId: string; completeLoginAfterConfirm: boolean } {
    if (mfaToken) {
      const ctx = this.verifyMfaToken(mfaToken);
      return {
        userId: ctx.sub,
        completeLoginAfterConfirm: ctx.purpose === "setup",
      };
    }
    if (!userId) throw new AppError("Authentication required", 401);
    return { userId, completeLoginAfterConfirm: false };
  }

  async initSetup(
    opts: { mfaToken?: string; userId?: string; actorType?: ActorType },
  ) {
    const { userId } = this.resolveUserId(opts.mfaToken, opts.userId);
    if (opts.userId && userId !== opts.userId) {
      throw new AppError("Forbidden", 403);
    }
    if (opts.mfaToken && opts.actorType) {
      const ctx = this.verifyMfaToken(opts.mfaToken);
      if (ctx.actorType !== opts.actorType) throw new AppError("Forbidden", 403);
    }

    const state = await authRepository.getMfaUserState(userId);
    if (!state) throw new AppError("User not found", 404);
    if (state.mfaEnabled) {
      throw new AppError("MFA is already enabled for this account", 400);
    }

    const secret = generateTotpSecret();
    const secretEnc = encryptSecret(secret);
    await authRepository.saveMfaPendingSecret(userId, secretEnc);

    const otpAuthUrl = buildOtpAuthUrl(state.email, secret);
    const qrCodeDataUrl = await buildQrDataUrl(otpAuthUrl);

    return {
      qrCodeDataUrl,
      manualSecret: secret,
      otpAuthUrl,
    };
  }

  async confirmSetup(
    dto: MfaSetupConfirmDto,
    meta: { ip?: string; ua?: string },
    opts: { userId?: string; actorType?: ActorType },
  ) {
    const { userId, completeLoginAfterConfirm } = this.resolveUserId(
      dto.mfaToken,
      opts.userId,
    );
    if (opts.userId && userId !== opts.userId) {
      throw new AppError("Forbidden", 403);
    }

    const state = await authRepository.getMfaUserState(userId);
    if (!state?.mfaSecretEnc) {
      throw new AppError("Start MFA setup before confirming", 400);
    }

    const secret = decryptSecret(state.mfaSecretEnc);
    const code = normalizeTotpCode(dto.code);
    if (!verifyTotpCode(secret, code)) {
      void AuditService.log({
        action: AUDIT.MFA_VERIFY_FAILED,
        entityType: "User",
        entityId: userId,
        performedByUserId: userId,
        description: "MFA setup confirmation failed — invalid code",
        ipAddress: meta.ip,
        userAgent: meta.ua,
      });
      throw new AppError("Invalid verification code", 400);
    }

    const { plain, hashed } = generateBackupCodes();
    await authRepository.enableMfa(userId, encryptSecret(secret), hashed);

    void AuditService.log({
      action: AUDIT.MFA_ENABLED,
      entityType: "User",
      entityId: userId,
      performedByUserId: userId,
      description: "MFA enabled via authenticator app",
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });

    if (completeLoginAfterConfirm) {
      const login = await this.completeLoginFromState(state, meta);
      return {
        ...login,
        backupCodes: plain,
        mfaEnabled: true,
      };
    }

    return {
      backupCodes: plain,
      mfaEnabled: true,
    };
  }

  async verifyLogin(dto: MfaVerifyDto, meta: { ip?: string; ua?: string }) {
    let ctx;
    try {
      ctx = JWTService.verifyMfaPendingToken(dto.mfaToken);
    } catch {
      throw new AppError("MFA session expired. Please sign in again.", 401);
    }

    if (ctx.purpose !== "login") {
      throw new AppError("Complete MFA setup before signing in", 400);
    }

    const state = await authRepository.getMfaUserState(ctx.sub);
    if (!state?.mfaEnabled || !state.mfaSecretEnc) {
      throw new AppError("MFA is not configured for this account", 400);
    }

    const code = dto.useBackupCode
      ? normalizeBackupCode(dto.code)
      : normalizeTotpCode(dto.code);

    let verified = false;

    if (dto.useBackupCode) {
      verified = await authRepository.consumeBackupCode(
        ctx.sub,
        hashBackupCode(code),
      );
    } else {
      const secret = decryptSecret(state.mfaSecretEnc);
      verified = verifyTotpCode(secret, code);
    }

    if (!verified) {
      void AuditService.log({
        action: AUDIT.MFA_VERIFY_FAILED,
        entityType: "User",
        entityId: ctx.sub,
        performedByUserId: ctx.sub,
        vendorId: state.vendorMembership?.vendorId,
        description: dto.useBackupCode
          ? "MFA login failed — invalid backup code"
          : "MFA login failed — invalid authenticator code",
        ipAddress: meta.ip,
        userAgent: meta.ua,
      });
      throw new AppError("Invalid verification code", 401);
    }

    void AuditService.log({
      action: AUDIT.MFA_VERIFY_SUCCESS,
      entityType: "User",
      entityId: ctx.sub,
      performedByUserId: ctx.sub,
      vendorId: state.vendorMembership?.vendorId,
      description: dto.useBackupCode
        ? "MFA login succeeded using backup code"
        : "MFA login succeeded",
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });

    return this.completeLoginFromState(state, meta);
  }

  async disable(
    userId: string,
    actorType: ActorType,
    dto: MfaDisableDto,
    meta: { ip?: string; ua?: string },
  ) {
    const [state, policy] = await Promise.all([
      authRepository.getMfaUserState(userId),
      platformConfigRepository.getMfaPolicy(),
    ]);
    if (!state) throw new AppError("User not found", 404);

    const enforced =
      actorType === "BUYER"
        ? policy.requireMfaBuyers
        : policy.requireMfaVendors;
    if (enforced) {
      throw new AppError(
        "MFA is required by your organization and cannot be disabled",
        400,
      );
    }

    const passwordOk = await PasswordService.compare(
      dto.password,
      state.passwordHash,
    );
    if (!passwordOk) throw new AppError("Invalid password", 401);

    if (!state.mfaEnabled || !state.mfaSecretEnc) {
      throw new AppError("MFA is not enabled", 400);
    }

    const secret = decryptSecret(state.mfaSecretEnc);
    if (!verifyTotpCode(secret, normalizeTotpCode(dto.code))) {
      void AuditService.log({
        action: AUDIT.MFA_VERIFY_FAILED,
        entityType: "User",
        entityId: userId,
        performedByUserId: userId,
        description: "MFA disable failed — invalid code",
        ipAddress: meta.ip,
        userAgent: meta.ua,
      });
      throw new AppError("Invalid verification code", 400);
    }

    await authRepository.disableMfa(userId);

    void AuditService.log({
      action: AUDIT.MFA_DISABLED,
      entityType: "User",
      entityId: userId,
      performedByUserId: userId,
      description: "MFA disabled",
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });
  }

  async regenerateBackupCodes(
    userId: string,
    dto: MfaRegenerateBackupCodesDto,
    meta: { ip?: string; ua?: string },
  ) {
    const state = await authRepository.getMfaUserState(userId);
    if (!state?.mfaEnabled || !state.mfaSecretEnc) {
      throw new AppError("MFA is not enabled", 400);
    }

    const passwordOk = await PasswordService.compare(
      dto.password,
      state.passwordHash,
    );
    if (!passwordOk) throw new AppError("Invalid password", 401);

    const secret = decryptSecret(state.mfaSecretEnc);
    if (!verifyTotpCode(secret, normalizeTotpCode(dto.code))) {
      throw new AppError("Invalid verification code", 400);
    }

    const { plain, hashed } = generateBackupCodes();
    await authRepository.updateMfaBackupCodes(userId, hashed);

    void AuditService.log({
      action: AUDIT.USER_UPDATED,
      entityType: "User",
      entityId: userId,
      performedByUserId: userId,
      description: "MFA backup codes regenerated",
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });

    return { backupCodes: plain };
  }

  buildPendingToken(input: {
    userId: string;
    email: string;
    actorType: ActorType;
    tokenVersion: number;
    purpose: "login" | "setup";
    vendorId?: string;
  }) {
    return JWTService.signMfaPendingToken({
      sub: input.userId,
      email: input.email,
      actorType: input.actorType,
      purpose: input.purpose,
      tokenVersion: input.tokenVersion,
      vendorId: input.vendorId,
    });
  }

  private async completeLoginFromState(
    state: NonNullable<Awaited<ReturnType<typeof authRepository.getMfaUserState>>>,
    meta: { ip?: string; ua?: string },
  ) {
    if (state.role === UserRole.BUYER) {
      const payload: Omit<JWTPayload, "sessionId"> = {
        sub: state.id,
        email: state.email,
        name: state.name,
        actorType: "BUYER",
        role: state.role,
        buyerPermission: state.buyerPermission,
        tokenVersion: state.tokenVersion,
        isSystemAdmin: state.buyerPermission === "PROCUREMENT_ADMIN",
        superAdminLevel:
          state.buyerPermission === "PROCUREMENT_ADMIN"
            ? "PROCUREMENT_ADMIN"
            : null,
      };
      const { tokens } = await this.completeLogin(
        state.id,
        payload,
        meta,
        `${state.name} logged in`,
      );
      return {
        tokens,
        user: {
          id: state.id,
          email: state.email,
          name: state.name,
          role: state.role,
          buyerPermission: state.buyerPermission,
          isSystemAdmin: state.buyerPermission === "PROCUREMENT_ADMIN",
        },
      };
    }

    const vendorId = state.vendorMembership?.vendorId;
    if (!vendorId) throw new AppError("No vendor company linked.", 403);

    const payload: Omit<JWTPayload, "sessionId"> = {
      sub: state.id,
      email: state.email,
      name: state.name,
      actorType: "VENDOR",
      role: state.role,
      vendorId,
      tokenVersion: state.tokenVersion,
      isSystemAdmin: false,
      superAdminLevel: null,
    };

    const { tokens } = await this.completeLogin(
      state.id,
      payload,
      meta,
      `${state.name} logged in (vendor)`,
      vendorId,
    );

    return {
      tokens,
      user: {
        id: state.id,
        email: state.email,
        name: state.name,
        role: state.role,
        vendorId,
      },
    };
  }
}

export { MfaService };
