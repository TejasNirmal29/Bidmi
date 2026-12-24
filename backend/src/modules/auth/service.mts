import crypto from "crypto";
import { prismaUnscoped as authPrisma } from "@/lib/prisma.mts";
import { VendorStatus } from "@prisma/client";
import { authRepository, type BuyerRecord } from "./repository.mts";
import AuditService from "@/utils/audit.service.mts";
import type {
  BuyerLoginDto,
  VendorLoginDto,
  PlatformLoginDto,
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
import { issuePasswordResetEmail } from "./password-reset.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { AUDIT } from "@/constants/main.mts";
import type { UpdateBuyerPermissionDto } from "./dto/buyer-team.dto.mts";
import type { CreateBuyerTeamMemberDto } from "./dto/buyer-team.dto.mts";
import type { UpdateBuyerTeamMemberDto } from "./dto/buyer-team.dto.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import { MfaService } from "./mfa.service.mts";
import { mfaEnforcedForActor } from "./mfa-policy.mts";
import type {
  MfaDisableDto,
  MfaPolicyUpdateDto,
  MfaRegenerateBackupCodesDto,
  MfaSetupConfirmDto,
  MfaVerifyDto,
} from "./dto/mfa.dto.mts";
import type { ActorType } from "./interface.mts";
import {
  withPlanClaims,
} from "./plan-payload.mts";
import {
  assertCanAddEmployee,
  assertCanAddSuperAdmin,
  withOrgQuotaLock,
  withOrgQuotaLocks,
} from "@/lib/planLimits.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";

const INVALID_CREDENTIALS = "Invalid email or password";

async function verifyLoginPassword(
  plain: string,
  hash: string | null | undefined,
): Promise<boolean> {
  const compareHash = hash ?? (await PasswordService.dummyHash());
  return PasswordService.compare(plain, compareHash);
}

async function resolveLoginAccount(email: string, password: string, role: "BUYER" | "VENDOR", organizationId?: string, adminOnly = false) {
  const candidates = await authPrisma.user.findMany({
    where: { email: email.trim().toLowerCase(), role, isActive: true,
      ...(adminOnly ? { buyerPermission: "PROCUREMENT_ADMIN" as const } : {}) },
    select: { id: true, passwordHash: true, organization: { select: { id: true, name: true, status: true, deletedAt: true } },
      vendorMembership: { select: { vendor: { select: { status: true, organization: { select: { id: true, name: true, status: true, deletedAt: true } } } } } } },
  });
  if (!candidates.length) await verifyLoginPassword(password, null);
  const matches: { id: string; organization: { id: string; name: string } }[] = [];
  for (const candidate of candidates) {
    const organization = role === "VENDOR" ? candidate.vendorMembership?.vendor.organization : candidate.organization;
    const valid = await verifyLoginPassword(password, candidate.passwordHash);
    if (!valid || !organization || organization.deletedAt || organization.status === "SUSPENDED" ||
      (role === "VENDOR" && candidate.vendorMembership?.vendor.status !== VendorStatus.ACTIVE) ||
      (organizationId && organization.id !== organizationId)) continue;
    matches.push({ id: candidate.id, organization: { id: organization.id, name: organization.name } });
  }
  if (!matches.length) throw new AppError(INVALID_CREDENTIALS, 401);
  if (matches.length > 1 && !organizationId) {
    return { organizationSelectionRequired: true as const, organizations: matches.map(m => m.organization) };
  }
  if (matches.length !== 1) throw new AppError(INVALID_CREDENTIALS, 401);
  return { organizationSelectionRequired: false as const, userId: matches[0].id, organizationId: matches[0].organization.id };
}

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

async function sendPasswordResetLink(identity: {
  id: string;
  email: string;
  name: string;
  type: "BUYER" | "VENDOR";
}) {
  await issuePasswordResetEmail(identity);
}

function toBuyerAuthUser(user: BuyerRecord) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    buyerPermission: user.buyerPermission,
    isSystemAdmin: user.buyerPermission === "PROCUREMENT_ADMIN",
    jobTitle: user.jobTitle,
    phone: user.phone,
    mfaEnabled: user.mfaEnabled,
    isFirstLogin: user.lastLoginAt == null,
  };
}

async function completeAuthenticatedLogin(
  userId: string,
  payload: Omit<JWTPayload, "sessionId">,
  meta: { ip?: string; ua?: string },
  description: string,
  vendorId?: string,
): Promise<{ tokens: AuthTokens }> {
  const tokens = await issueAuthTokens(userId, payload, meta);
  void authRepository.updateLastLogin(userId).catch(() => {});

  void AuditService.log({
    action: AUDIT.USER_LOGIN,
    entityType: "User",
    entityId: userId,
    performedByUserId: userId,
    organizationId: payload.organizationId ?? null,
    vendorId,
    description,
    ipAddress: meta.ip,
    userAgent: meta.ua,
  });

  return { tokens };
}

const mfaService = new MfaService(completeAuthenticatedLogin);

class AuthService {
  async listBuyerTeam(): Promise<
    Array<{
      id: string;
      email: string;
      name: string;
      role: string;
      buyerPermission: string;
      isActive: boolean;
      inviteStatus: string;
      tokenVersion: number;
      avatarUrl: string | null;
      jobTitle: string | null;
      phone: string | null;
      lastLoginAt: Date | null;
      createdAt: Date;
    }>
  > {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const rows = await authRepository.listBuyerTeam(organizationId);
    return rows.map((member) => ({
      ...member,
      inviteStatus: member.lastLoginAt ? "Active" : "Invited",
      canSendInvite: !member.lastLoginAt,
    }));
  }

  async createBuyerTeamMember(
    dto: CreateBuyerTeamMemberDto,
    meta: { ip?: string; ua?: string },
    performedByUserId: string,
  ) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const existing = await authRepository.findBuyerByEmail(
      dto.email,
      organizationId,
    );
    if (existing) {
      throw new AppError("A buyer with this email already exists", 409);
    }

    const placeholderHash = await PasswordService.hash(
      crypto.randomBytes(32).toString("hex"),
    );

    const quota = dto.buyerPermission === "PROCUREMENT_ADMIN" ? "admins" : "employees";
    const member = await withOrgQuotaLock(organizationId, quota, async () => {
      if (dto.buyerPermission === "PROCUREMENT_ADMIN") {
        await assertCanAddSuperAdmin(organizationId);
      } else {
        await assertCanAddEmployee(organizationId);
      }
      return authRepository.createBuyerUser({
        email: dto.email,
        name: dto.name,
        passwordHash: placeholderHash,
        buyerPermission: dto.buyerPermission,
        jobTitle: dto.department?.trim() || null,
        organizationId,
      });
    });

    await sendPasswordResetLink({
      id: member.id,
      email: member.email,
      name: member.name,
      type: "BUYER",
    });

    void AuditService.log({
      action: AUDIT.USER_UPDATED,
      entityType: "User",
      entityId: member.id,
      performedByUserId,
      description: `Buyer team member invited: ${member.email}`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });

    return {
      ...member,
      inviteStatus: "Invited",
      canSendInvite: true,
    };
  }

  async updateBuyerTeamPermission(
    buyerId: string,
    dto: UpdateBuyerPermissionDto,
    meta: { ip?: string; ua?: string },
    performedByUserId: string,
  ): Promise<void> {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const member = await authRepository.findBuyerTeamMemberById(
      buyerId,
      organizationId,
    );
    if (!member) throw new AppError("Buyer team member not found", 404);

    if (member.buyerPermission === dto.buyerPermission) return;

    if (
      dto.buyerPermission === "PROCUREMENT_ADMIN" &&
      member.buyerPermission !== "PROCUREMENT_ADMIN"
    ) {
      await withOrgQuotaLock(organizationId, "admins", async () => {
        await assertCanAddSuperAdmin(organizationId);
        const updated = await authRepository.updateBuyerPermission(
          buyerId,
          organizationId,
          dto.buyerPermission,
        );
        if (!updated) throw new AppError("Buyer team member not found", 404);
      });
    } else if (
      member.buyerPermission === "PROCUREMENT_ADMIN" &&
      dto.buyerPermission !== "PROCUREMENT_ADMIN"
    ) {
      await withOrgQuotaLocks(organizationId, ["admins", "employees"], async () => {
        if (member.isActive) {
          const remainingAdmins = await authRepository.countActiveBuyerAdmins(organizationId, buyerId);
          if (remainingAdmins < 1) throw new AppError("At least one active buyer admin is required", 400);
          await assertCanAddEmployee(organizationId);
        }
        const updated = await authRepository.updateBuyerPermission(
          buyerId,
          organizationId,
          dto.buyerPermission,
        );
        if (!updated) throw new AppError("Buyer team member not found", 404);
      });
    } else {
      const updated = await authRepository.updateBuyerPermission(
        buyerId,
        organizationId,
        dto.buyerPermission,
      );
      if (!updated) throw new AppError("Buyer team member not found", 404);
    }
    // tokenVersion + sessions revoked inside updateBuyerPermission.

    void AuditService.log({
      action: AUDIT.USER_UPDATED,
      entityType: "User",
      entityId: buyerId,
      performedByUserId,
      description: `${member.name} permission updated to ${dto.buyerPermission}`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });
  }

  async updateBuyerTeamMember(
    buyerId: string,
    dto: UpdateBuyerTeamMemberDto,
    meta: { ip?: string; ua?: string },
    performedByUserId: string,
  ) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const member = await authRepository.findBuyerTeamMemberById(
      buyerId,
      organizationId,
    );
    if (!member) throw new AppError("Buyer team member not found", 404);
    if (buyerId === performedByUserId) {
      throw new AppError("You cannot edit your own team profile here", 400);
    }

    const applyUpdate = async () => {
      if (
        dto.buyerPermission === "PROCUREMENT_ADMIN" &&
        member.buyerPermission !== "PROCUREMENT_ADMIN"
      ) {
        await assertCanAddSuperAdmin(organizationId);
      }
      return authRepository.updateBuyerTeamMember(buyerId, organizationId, {
        ...(dto.name ? { name: dto.name } : {}),
        ...(dto.department !== undefined
          ? { jobTitle: dto.department.trim() || null }
          : {}),
        ...(dto.buyerPermission ? { buyerPermission: dto.buyerPermission } : {}),
      });
    };

    const promotingToAdmin = dto.buyerPermission === "PROCUREMENT_ADMIN" &&
      member.buyerPermission !== "PROCUREMENT_ADMIN";
    const demotingToEmployee = dto.buyerPermission !== undefined &&
      member.buyerPermission === "PROCUREMENT_ADMIN" &&
      dto.buyerPermission !== "PROCUREMENT_ADMIN";
    const updated = promotingToAdmin
      ? await withOrgQuotaLock(organizationId, "admins", applyUpdate)
      : demotingToEmployee
        ? await withOrgQuotaLocks(organizationId, ["admins", "employees"], async () => {
            if (member.isActive) {
              const remainingAdmins = await authRepository.countActiveBuyerAdmins(organizationId, buyerId);
              if (remainingAdmins < 1) throw new AppError("At least one active buyer admin is required", 400);
              await assertCanAddEmployee(organizationId);
            }
            return applyUpdate();
          })
        : await applyUpdate();
    if (!updated) throw new AppError("Buyer team member not found", 404);
    // Permission change revokes sessions inside updateBuyerTeamMember.

    void AuditService.log({
      action: AUDIT.USER_UPDATED,
      entityType: "User",
      entityId: buyerId,
      performedByUserId,
      description: `Buyer team member updated: ${updated.email}`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });

    return {
      ...updated,
      inviteStatus: updated.lastLoginAt ? "Active" : "Invited",
      canSendInvite: !updated.lastLoginAt,
    };
  }

  async sendBuyerTeamPasswordResetLink(
    buyerId: string,
    meta: { ip?: string; ua?: string },
    performedByUserId: string,
  ): Promise<void> {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const member = await authRepository.findBuyerTeamMemberById(
      buyerId,
      organizationId,
    );
    if (!member) throw new AppError("Buyer team member not found", 404);

    await sendPasswordResetLink({
      id: member.id,
      email: member.email,
      name: member.name,
      type: "BUYER",
    });

    void AuditService.log({
      action: AUDIT.PASSWORD_RESET_REQUESTED,
      entityType: "User",
      entityId: buyerId,
      performedByUserId,
      description: `Password reset / invite link sent to ${member.email}`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });
  }

  async deactivateBuyerTeamMember(
    buyerId: string,
    meta: { ip?: string; ua?: string },
    performedByUserId: string,
  ) {
    if (buyerId === performedByUserId) {
      throw new AppError("You cannot remove your own account", 400);
    }

    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const member = await authRepository.findBuyerTeamMemberById(
      buyerId,
      organizationId,
    );
    if (!member) throw new AppError("Buyer team member not found", 404);
    if (!member.isActive) {
      throw new AppError("Team member is already inactive", 400);
    }

    if (member.buyerPermission === "PROCUREMENT_ADMIN") {
      const remainingAdmins = await authRepository.countActiveBuyerAdmins(
        organizationId,
        buyerId,
      );
      if (remainingAdmins < 1) {
        throw new AppError("At least one active buyer admin is required", 400);
      }
    }

    const updated = await authRepository.deactivateBuyerTeamMember(
      buyerId,
      organizationId,
    );
    if (!updated) throw new AppError("Buyer team member not found", 404);
    const { invalidateTokenVersionCache } = await import(
      "@/lib/auth-token.mts"
    );
    invalidateTokenVersionCache(buyerId);

    void AuditService.log({
      action: AUDIT.USER_UPDATED,
      entityType: "User",
      entityId: buyerId,
      performedByUserId,
      description: `Buyer team member deactivated: ${member.email}`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });

    return updated;
  }

  async buyerLogin(dto: BuyerLoginDto, meta: { ip?: string; ua?: string }) {
    const resolved = await resolveLoginAccount(dto.email, dto.password, "BUYER", dto.organizationId, false);
    if (resolved.organizationSelectionRequired) return resolved;
    const user = await authRepository.findUserById(resolved.userId);
    const passwordOk = Boolean(user);

    if (!user || !passwordOk)
      throw new AppError(INVALID_CREDENTIALS, 401);
    if (user.organizationId !== resolved.organizationId || user.role !== "BUYER") throw new AppError(INVALID_CREDENTIALS, 401);
    if (!user.isActive) throw new AppError("Account is deactivated", 403);
    if (!user.organizationId)
      throw new AppError("Organization context required", 403);

    const policy = await platformConfigRepository.getMfaPolicy(
      user.organizationId,
    );

    if (user.mfaEnabled) {
      return {
        mfaRequired: true,
        mfaToken: mfaService.buildPendingToken({
          userId: user.id,
          email: user.email,
          actorType: "BUYER",
          tokenVersion: user.tokenVersion,
          purpose: "login",
        }),
        user: toBuyerAuthUser(user),
      };
    }

    if (policy.requireMfaBuyers) {
      return {
        mfaSetupRequired: true,
        mfaToken: mfaService.buildPendingToken({
          userId: user.id,
          email: user.email,
          actorType: "BUYER",
          tokenVersion: user.tokenVersion,
          purpose: "setup",
        }),
        user: toBuyerAuthUser(user),
      };
    }

    const payload = await withPlanClaims({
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
      organizationId: user.organizationId,
    });

    const { tokens } = await completeAuthenticatedLogin(
      user.id,
      payload,
      meta,
      `${user.name} logged in`,
    );

    return {
      tokens,
      user: { ...toBuyerAuthUser(user), organizationId: user.organizationId },
    };
  }

  async vendorLogin(dto: VendorLoginDto, meta: { ip?: string; ua?: string }) {
    const resolved = await resolveLoginAccount(dto.email, dto.password, "VENDOR", dto.organizationId, false);
    if (resolved.organizationSelectionRequired) return resolved;
    const user = await authRepository.findVendorUserById(resolved.userId);
    const passwordOk = Boolean(user);

    if (!user || !passwordOk)
      throw new AppError(INVALID_CREDENTIALS, 401);
    if (user.vendorMembership?.vendor.organizationId !== resolved.organizationId || user.role !== "VENDOR") throw new AppError(INVALID_CREDENTIALS, 401);
    if (!user.isActive) throw new AppError("Account is deactivated", 403);
    if (!user.vendorMembership)
      throw new AppError("No vendor company linked.", 403);

    const { vendor } = user.vendorMembership;
    if (vendor.status !== VendorStatus.ACTIVE)
      throw new AppError("Vendor company status inactive", 403);

    const organizationId = vendor.organizationId;
    const policy = await platformConfigRepository.getMfaPolicy(organizationId);

    if (user.mfaEnabled) {
      return {
        mfaRequired: true,
        mfaToken: mfaService.buildPendingToken({
          userId: user.id,
          email: user.email,
          actorType: "VENDOR",
          tokenVersion: user.tokenVersion,
          purpose: "login",
          vendorId: vendor.id,
        }),
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          vendorId: vendor.id,
          organizationId,
          isIravyaProcurementOnly: vendor.isIravyaProcurementOnly,
          mfaEnabled: user.mfaEnabled,
        },
      };
    }

    if (policy.requireMfaVendors) {
      return {
        mfaSetupRequired: true,
        mfaToken: mfaService.buildPendingToken({
          userId: user.id,
          email: user.email,
          actorType: "VENDOR",
          tokenVersion: user.tokenVersion,
          purpose: "setup",
          vendorId: vendor.id,
        }),
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          vendorId: vendor.id,
          organizationId,
          isIravyaProcurementOnly: vendor.isIravyaProcurementOnly,
          mfaEnabled: false,
        },
      };
    }

    const payload = await withPlanClaims({
      sub: user.id,
      email: user.email,
      name: user.name,
      actorType: "VENDOR",
      role: user.role,
      vendorId: vendor.id,
      tokenVersion: user.tokenVersion,
      isSystemAdmin: false,
      superAdminLevel: null,
      organizationId,
    });

    const { tokens } = await completeAuthenticatedLogin(
      user.id,
      payload,
      meta,
      `${user.name} logged in (vendor)`,
      vendor.id,
    );

    return {
      tokens,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        vendorId: vendor.id,
        organizationId,
        isIravyaProcurementOnly: vendor.isIravyaProcurementOnly,
        mfaEnabled: user.mfaEnabled,
      },
    };
  }

  async platformLogin(
    dto: PlatformLoginDto,
    meta: { ip?: string; ua?: string },
  ) {
    const user = await authRepository.findPlatformByEmail(dto.email);
    const passwordOk = await verifyLoginPassword(dto.password, user?.passwordHash);

    if (!user || !passwordOk)
      throw new AppError(INVALID_CREDENTIALS, 401);
    if (!user.isActive) throw new AppError("Account is deactivated", 403);

    const platformUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      actorType: "PLATFORM" as const,
      isSystemAdmin: true,
      organizationId: null,
      mfaEnabled: Boolean(user.mfaEnabled),
    };

    if (user.mfaEnabled) {
      return {
        mfaRequired: true,
        mfaToken: mfaService.buildPendingToken({
          userId: user.id,
          email: user.email,
          actorType: "PLATFORM",
          tokenVersion: user.tokenVersion,
          purpose: "login",
        }),
        user: platformUser,
      };
    }

    if (
      mfaEnforcedForActor("PLATFORM", {
        requireMfaBuyers: false,
        requireMfaVendors: false,
      })
    ) {
      return {
        mfaSetupRequired: true,
        mfaToken: mfaService.buildPendingToken({
          userId: user.id,
          email: user.email,
          actorType: "PLATFORM",
          tokenVersion: user.tokenVersion,
          purpose: "setup",
        }),
        user: platformUser,
      };
    }

    const { tokens } = await completeAuthenticatedLogin(
      user.id,
      {
        sub: user.id,
        email: user.email,
        name: user.name,
        actorType: "PLATFORM",
        role: user.role,
        tokenVersion: user.tokenVersion,
        isSystemAdmin: true,
        superAdminLevel: "PLATFORM",
        organizationId: null,
        planCode: null,
        features: null,
      },
      meta,
      `${user.name} logged in (platform)`,
    );
    return { tokens, user: platformUser };
  }

  async adminLogin(dto: BuyerLoginDto, meta: { ip?: string; ua?: string }) {
    const resolved = await resolveLoginAccount(dto.email, dto.password, "BUYER", dto.organizationId, true);
    if (resolved.organizationSelectionRequired) return resolved;
    const user = await authRepository.findUserById(resolved.userId);
    const passwordOk = Boolean(user);

    if (!user || !passwordOk)
      throw new AppError("Invalid admin credentials", 401);
    if (user.organizationId !== resolved.organizationId || user.role !== "BUYER" || user.buyerPermission !== "PROCUREMENT_ADMIN") throw new AppError(INVALID_CREDENTIALS, 401);
    if (!user.isActive) throw new AppError("Account is deactivated", 403);
    if (!user.organizationId)
      throw new AppError("Organization context required", 403);

    const policy = await platformConfigRepository.getMfaPolicy(
      user.organizationId,
    );

    if (user.mfaEnabled) {
      return {
        mfaRequired: true,
        mfaToken: mfaService.buildPendingToken({
          userId: user.id,
          email: user.email,
          actorType: "BUYER",
          tokenVersion: user.tokenVersion,
          purpose: "login",
        }),
        user: toBuyerAuthUser(user),
      };
    }

    if (policy.requireMfaBuyers) {
      return {
        mfaSetupRequired: true,
        mfaToken: mfaService.buildPendingToken({
          userId: user.id,
          email: user.email,
          actorType: "BUYER",
          tokenVersion: user.tokenVersion,
          purpose: "setup",
        }),
        user: toBuyerAuthUser(user),
      };
    }

    const payload = await withPlanClaims({
      sub: user.id,
      email: user.email,
      name: user.name,
      actorType: "BUYER",
      role: user.role,
      buyerPermission: user.buyerPermission,
      tokenVersion: user.tokenVersion,
      isSystemAdmin: true,
      superAdminLevel: "PROCUREMENT_ADMIN",
      organizationId: user.organizationId,
    });

    const tokens = await issueAuthTokens(user.id, payload, meta);
    void authRepository.updateLastLogin(user.id).catch(() => {});

    void AuditService.log({
      action: AUDIT.USER_LOGIN,
      entityType: "User",
      entityId: user.id,
      performedByUserId: user.id,
      organizationId: user.organizationId,
      description: `${user.name} logged in (admin)`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });

    return {
      tokens,
      user: { ...toBuyerAuthUser(user), organizationId: user.organizationId },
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
    let actorType: "BUYER" | "VENDOR" | "PLATFORM" = "BUYER";
    let vendorId: string | undefined;

    const buyer = await authRepository.findUserById(decoded.sub);
    if (buyer && !buyer.isActive) {
      void authRepository.deleteSession(session.id);
      throw new AppError("Account is deactivated", 403);
    }
    if (buyer?.role === "PLATFORM_SUPER_ADMIN") {
      actorName = buyer.name;
      actorType = "PLATFORM";
      payload = {
        sub: decoded.sub,
        email: buyer.email,
        name: buyer.name,
        actorType: "PLATFORM",
        role: buyer.role,
        tokenVersion: currentVersion,
        isSystemAdmin: true,
        superAdminLevel: "PLATFORM",
        organizationId: null,
        planCode: null,
        features: null,
      };
    } else if (buyer) {
      actorName = buyer.name;
      payload = await withPlanClaims({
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
        organizationId: buyer.organizationId,
      });
    } else {
      const vendor = await authRepository.findVendorUserById(decoded.sub);
      if (!vendor || !vendor.vendorMembership)
        throw new AppError("Identity payload detached", 401);
      if (!vendor.isActive) {
        void authRepository.deleteSession(session.id);
        throw new AppError("Account is deactivated", 403);
      }
      actorName = vendor.name;
      actorType = "VENDOR";
      vendorId = vendor.vendorMembership.vendorId;
      payload = await withPlanClaims({
        sub: decoded.sub,
        email: vendor.email,
        name: vendor.name,
        actorType: "VENDOR",
        role: vendor.role,
        vendorId,
        tokenVersion: currentVersion,
        isSystemAdmin: false,
        superAdminLevel: null,
        organizationId: vendor.vendorMembership.vendor.organizationId,
      });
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
      organizationId: payload.organizationId ?? null,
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
    const candidates = await authPrisma.user.findMany({
      where: { email: dto.email.trim().toLowerCase(), isActive: true,
        role: { in: dto.actorType ? [dto.actorType] : ["BUYER", "VENDOR"] } },
      select: { id: true, email: true, name: true, role: true,
        organization: { select: { id: true, status: true, deletedAt: true } },
        vendorMembership: { select: { vendor: { select: { status: true, organization: { select: { id: true, status: true, deletedAt: true } } } } } } },
    });
    for (const candidate of candidates) {
      const org = candidate.role === "VENDOR" ? candidate.vendorMembership?.vendor.organization : candidate.organization;
      if (!org || org.deletedAt || org.status === "SUSPENDED" ||
        (candidate.role === "VENDOR" && candidate.vendorMembership?.vendor.status !== VendorStatus.ACTIVE)) continue;
      const type = candidate.role === "VENDOR" ? "VENDOR" : "BUYER";
      await sendPasswordResetLink({ id: candidate.id, email: candidate.email, name: candidate.name, type });
      void AuditService.log({ action: AUDIT.PASSWORD_RESET_REQUESTED, entityType: "User", entityId: candidate.id,
        performedByUserId: candidate.id, organizationId: org.id, description: `Password reset requested for ${candidate.email}`,
        ipAddress: meta.ip, userAgent: meta.ua });
    }
  }

  async resetPassword(
    dto: ResetPasswordDto,
    meta: { ip?: string },
  ): Promise<void> {
    let decoded: PasswordResetTokenPayload;
    try {
      decoded = JWTService.verifyPasswordResetToken(dto.token);
    } catch {
      throw new AppError(
        "This link was already used or expired. Request a new password reset email.",
        400,
      );
    }

    const hashed = await PasswordService.hash(dto.password);
    await authRepository.completePasswordReset({
      userId: decoded.sub,
      passwordHash: hashed,
      jti: decoded.jti,
      tokenVersion: decoded.tokenVersion,
    });

    const resetUser =
      (await authRepository.findUserById(decoded.sub)) ??
      (await authRepository.findVendorUserById(decoded.sub));
    const resetOrgId =
      resetUser && "organizationId" in resetUser
        ? resetUser.organizationId
        : resetUser?.vendorMembership?.vendor.organizationId ?? null;

    void AuditService.log({
      action: AUDIT.PASSWORD_RESET_COMPLETED,
      entityType: "User",
      entityId: decoded.sub,
      performedByUserId: decoded.sub,
      organizationId: resetOrgId,
      description: `Password reset completed for ${decoded.email}`,
      ipAddress: meta.ip,
    });
  }

  async changePassword(
    userId: string,
    actorType: ActorType,
    dto: ChangePasswordDto,
    currentSessionId: string,
    meta: { ip?: string; ua?: string },
  ): Promise<void> {
    const user =
      actorType === "VENDOR"
        ? await authRepository.findVendorUserById(userId)
        : await authRepository.findUserById(userId);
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
    actorType: ActorType,
    meta: { ip?: string },
  ): Promise<void> {
    const user =
      actorType === "VENDOR"
        ? await authRepository.findVendorUserById(userId)
        : await authRepository.findUserById(userId);
    await authRepository.deleteSession(sessionId);
    await authRepository.incrementTokenVersion(userId);

    void AuditService.log({
      action: AUDIT.USER_LOGOUT,
      entityType: "User",
      entityId: userId,
      performedByUserId: userId,
      organizationId:
        user && "organizationId" in user
          ? user.organizationId
          : user?.vendorMembership?.vendor.organizationId ?? null,
      description: `${user?.name ?? "User"} logged out`,
      ipAddress: meta.ip,
    });
  }

  async logoutAllDevices(
    userId: string,
    actorType: ActorType,
    meta: { ip?: string; ua?: string },
  ): Promise<void> {
    const user =
      actorType === "VENDOR"
        ? await authRepository.findVendorUserById(userId)
        : await authRepository.findUserById(userId);
    await authRepository.deleteAllSessions(userId);
    await authRepository.incrementTokenVersion(userId);

    void AuditService.log({
      action: AUDIT.USER_LOGOUT_ALL,
      entityType: "User",
      entityId: userId,
      performedByUserId: userId,
      organizationId:
        user && "organizationId" in user
          ? user.organizationId
          : user?.vendorMembership?.vendor.organizationId ?? null,
      description: `${user?.name ?? "User"} logged out from all devices`,
      ipAddress: meta.ip,
      userAgent: meta.ua,
    });
  }

  async getMfaStatus(userId: string, actorType: ActorType) {
    return mfaService.getStatus(userId, actorType);
  }

  async getMfaPolicy() {
    return mfaService.getPolicy();
  }

  async updateMfaPolicy(
    dto: MfaPolicyUpdateDto,
    performedByUserId: string,
    meta: { ip?: string; ua?: string },
  ) {
    return mfaService.updatePolicy(dto, performedByUserId, meta);
  }

  async initMfaSetup(
    opts: { mfaToken?: string; userId?: string; actorType?: ActorType },
  ) {
    return mfaService.initSetup(opts);
  }

  async confirmMfaSetup(
    dto: MfaSetupConfirmDto,
    meta: { ip?: string; ua?: string },
    opts: { userId?: string; actorType?: ActorType },
  ) {
    return mfaService.confirmSetup(dto, meta, opts);
  }

  async verifyMfaLogin(dto: MfaVerifyDto, meta: { ip?: string; ua?: string }) {
    return mfaService.verifyLogin(dto, meta);
  }

  async disableMfa(
    userId: string,
    actorType: ActorType,
    dto: MfaDisableDto,
    meta: { ip?: string; ua?: string },
  ) {
    return mfaService.disable(userId, actorType, dto, meta);
  }

  async regenerateMfaBackupCodes(
    userId: string,
    dto: MfaRegenerateBackupCodesDto,
    meta: { ip?: string; ua?: string },
  ) {
    return mfaService.regenerateBackupCodes(userId, dto, meta);
  }
}

export const authService = new AuthService();
