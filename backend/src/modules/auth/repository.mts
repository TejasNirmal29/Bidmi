import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { Prisma, UserRole, VendorStatus, BuyerPermission } from "@prisma/client";
import crypto from "crypto";
import { AppError } from "@/middlewares/error.middleware.mts";
import JWTService from "@/lib/jwt.mts";

export interface BuyerRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: UserRole;
  buyerPermission: string;
  isActive: boolean;
  tokenVersion: number;
  avatarUrl: string | null;
  jobTitle: string | null;
  phone: string | null;
  lastLoginAt: Date | null;
  mfaEnabled: boolean;
  organizationId: string | null;
}

export interface VendorUserRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: UserRole;
  isActive: boolean;
  tokenVersion: number;
  avatarUrl: string | null;
  jobTitle: string | null;
  mfaEnabled: boolean;
  vendorMembership: {
    vendorId: string;
    isAdmin: boolean;
    vendor: {
      id: string;
      vendorCode: string;
      tradingName: string;
      status: VendorStatus;
      supplyCategories: string[];
      organizationId: string;
      isIravyaProcurementOnly: boolean;
    };
  } | null;
}

export interface BuyerTeamRecord {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  buyerPermission: string;
  isActive: boolean;
  tokenVersion: number;
  avatarUrl: string | null;
  jobTitle: string | null;
  phone: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}

const buyerSelect = {
  id: true,
  email: true,
  name: true,
  passwordHash: true,
  role: true,
  buyerPermission: true,
  isActive: true,
  tokenVersion: true,
  avatarUrl: true,
  jobTitle: true,
  phone: true,
  lastLoginAt: true,
  mfaEnabled: true,
  organizationId: true,
} satisfies Prisma.UserSelect;

const vendorSelect = {
  id: true,
  email: true,
  name: true,
  passwordHash: true,
  role: true,
  isActive: true,
  tokenVersion: true,
  avatarUrl: true,
  jobTitle: true,
  mfaEnabled: true,
  vendorMembership: {
    include: {
      vendor: {
        select: {
          id: true,
          vendorCode: true,
          tradingName: true,
          status: true,
          supplyCategories: true,
          organizationId: true,
          isIravyaProcurementOnly: true,
        },
      },
    },
  },
} satisfies Prisma.UserSelect;

const buyerTeamSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  buyerPermission: true,
  isActive: true,
  tokenVersion: true,
  avatarUrl: true,
  jobTitle: true,
  phone: true,
  lastLoginAt: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

class AuthRepository {
  async findBuyerByEmail(
    email: string,
    organizationId?: string | null,
  ): Promise<BuyerRecord | null> {
    return prisma.user.findFirst({
      where: {
        email: email.toLowerCase().trim(),
        role: UserRole.BUYER,
        ...(organizationId ? { organizationId } : {}),
      },
      select: buyerSelect,
    });
  }

  async countBuyersByEmail(email: string): Promise<number> {
    return prisma.user.count({
      where: {
        email: email.toLowerCase().trim(),
        role: UserRole.BUYER,
      },
    });
  }

  async countVendorsByEmail(email: string): Promise<number> {
    return prisma.user.count({
      where: {
        email: email.toLowerCase().trim(),
        role: UserRole.VENDOR,
      },
    });
  }

  async findPlatformByEmail(email: string): Promise<BuyerRecord | null> {
    return prisma.user.findFirst({
      where: {
        email: email.toLowerCase().trim(),
        role: UserRole.PLATFORM_SUPER_ADMIN,
        organizationId: null,
      },
      select: buyerSelect,
    });
  }

  async findVendorByEmail(
    email: string,
    organizationId?: string | null,
  ): Promise<VendorUserRecord | null> {
    return prisma.user.findFirst({
      where: {
        email: email.toLowerCase().trim(),
        role: UserRole.VENDOR,
        ...(organizationId ? { organizationId } : {}),
      },
      select: vendorSelect,
    }) as Promise<VendorUserRecord | null>;
  }

  async findAdminByEmail(
    email: string,
    organizationId?: string | null,
  ): Promise<BuyerRecord | null> {
    return prisma.user.findFirst({
      where: {
        email: email.toLowerCase().trim(),
        role: UserRole.BUYER,
        buyerPermission: "PROCUREMENT_ADMIN",
        isActive: true,
        ...(organizationId ? { organizationId } : {}),
      },
      select: buyerSelect,
    });
  }

  async findUserById(id: string): Promise<BuyerRecord | null> {
    return prisma.user.findFirst({
      where: {
        id,
        role: { in: [UserRole.BUYER, UserRole.PLATFORM_SUPER_ADMIN] },
      },
      select: buyerSelect,
    });
  }

  async findVendorUserById(id: string): Promise<VendorUserRecord | null> {
    return prisma.user.findFirst({
      where: { id, role: UserRole.VENDOR },
      select: vendorSelect,
    }) as Promise<VendorUserRecord | null>;
  }

  async listBuyerTeam(organizationId: string): Promise<BuyerTeamRecord[]> {
    return prisma.user.findMany({
      where: {
        organizationId,
        role: UserRole.BUYER,
        isActive: true,
      },
      select: buyerTeamSelect,
      orderBy: [{ buyerPermission: "asc" }, { name: "asc" }],
    }) as Promise<BuyerTeamRecord[]>;
  }

  async findBuyerTeamMemberById(
    id: string,
    organizationId: string,
  ): Promise<BuyerTeamRecord | null> {
    return prisma.user.findFirst({
      where: { id, organizationId, role: UserRole.BUYER },
      select: buyerTeamSelect,
    }) as Promise<BuyerTeamRecord | null>;
  }

  async updateBuyerTeamMember(
    id: string,
    organizationId: string,
    data: {
      name?: string;
      jobTitle?: string | null;
      buyerPermission?: BuyerPermission;
    },
  ) {
    const existing = await this.findBuyerTeamMemberById(id, organizationId);
    if (!existing) return null;
    const permissionChanged =
      data.buyerPermission !== undefined &&
      data.buyerPermission !== existing.buyerPermission;
    const updated = await prisma.user.update({
      where: { id },
      data: {
        ...data,
        ...(permissionChanged
          ? { tokenVersion: { increment: 1 } }
          : {}),
      },
      select: buyerTeamSelect,
    });
    if (permissionChanged) {
      await prisma.userSession.deleteMany({ where: { userId: id } });
      const { invalidateTokenVersionCache } = await import(
        "@/lib/auth-token.mts"
      );
      invalidateTokenVersionCache(id);
    }
    return updated;
  }

  async updateBuyerPermission(
    id: string,
    organizationId: string,
    buyerPermission: BuyerPermission,
  ): Promise<boolean> {
    const existing = await this.findBuyerTeamMemberById(id, organizationId);
    if (!existing) return false;
    // Privilege mutation must bump tokenVersion + clear sessions (AUTHZ invariant).
    await prisma.user.update({
      where: { id },
      data: { buyerPermission, tokenVersion: { increment: 1 } },
    });
    await prisma.userSession.deleteMany({ where: { userId: id } });
    const { invalidateTokenVersionCache } = await import("@/lib/auth-token.mts");
    invalidateTokenVersionCache(id);
    return true;
  }

  async deactivateBuyerTeamMember(
    id: string,
    organizationId: string,
  ): Promise<BuyerTeamRecord | null> {
    const existing = await this.findBuyerTeamMemberById(id, organizationId);
    if (!existing) return null;
    const updated = await prisma.user.update({
      where: { id },
      data: { isActive: false, tokenVersion: { increment: 1 } },
      select: buyerTeamSelect,
    });
    await prisma.userSession.deleteMany({ where: { userId: id } });
    return updated as BuyerTeamRecord;
  }

  async countActiveBuyerAdmins(
    organizationId: string,
    excludeUserId?: string,
  ): Promise<number> {
    return prisma.user.count({
      where: {
        organizationId,
        role: UserRole.BUYER,
        isActive: true,
        buyerPermission: "PROCUREMENT_ADMIN",
        ...(excludeUserId ? { NOT: { id: excludeUserId } } : {}),
      },
    });
  }

  async countAdminsByEmail(email: string): Promise<number> {
    return prisma.user.count({
      where: {
        email: email.toLowerCase().trim(),
        role: UserRole.BUYER,
        buyerPermission: "PROCUREMENT_ADMIN",
        isActive: true,
        organizationId: { not: null },
      },
    });
  }

  async createSession(
    userId: string,
    tokenHash: string,
    ip?: string,
    ua?: string,
  ): Promise<string> {
    const session = await prisma.userSession.create({
      data: {
        userId,
        tokenHash,
        ipAddress: ip ?? null,
        userAgent: ua ?? null,
        expiresAt: new Date(Date.now() + JWTService.refreshTokenExpirySeconds * 1000),
      },
    });
    return session.id;
  }

  async setSessionTokenHash(id: string, tokenHash: string): Promise<void> {
    await prisma.userSession.update({
      where: { id },
      data: { tokenHash },
    });
  }

  async findSessionById(id: string) {
    return prisma.userSession.findUnique({ where: { id } });
  }

  async rotateSession(
    id: string,
    newHash: string,
    ip?: string,
    ua?: string,
  ): Promise<string> {
    const updated = await prisma.userSession.update({
      where: { id },
      data: {
        tokenHash: newHash,
        ipAddress: ip ?? null,
        userAgent: ua ?? null,
        expiresAt: new Date(Date.now() + JWTService.refreshTokenExpirySeconds * 1000),
      },
    });
    return updated.id;
  }

  async deleteSession(id: string): Promise<void> {
    await prisma.userSession.deleteMany({ where: { id } });
  }

  async deleteAllSessions(userId: string): Promise<void> {
    await prisma.userSession.deleteMany({ where: { userId } });
  }

  async deleteAllSessionsExcept(
    userId: string,
    currentSessionId: string,
  ): Promise<void> {
    await prisma.userSession.deleteMany({
      where: {
        userId,
        NOT: { id: currentSessionId },
      },
    });
  }

  async getTokenVersion(userId: string): Promise<number | null> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { tokenVersion: true },
    });
    return user?.tokenVersion ?? null;
  }

  async setPasswordResetJtiHash(userId: string, jtiHash: string): Promise<void> {
    await prisma.user.update({
      where: { id: userId },
      data: { passwordResetJtiHash: jtiHash },
    });
  }

  /**
   * Consume the reset jti, set the new password, bump tokenVersion, drop
   * sessions, and activate a PENDING vendor in one unscoped transaction.
   */
  async completePasswordReset(input: {
    userId: string;
    passwordHash: string;
    jti?: string;
    tokenVersion?: number;
  }): Promise<void> {
    const USED =
      "This link was already used or expired. Request a new password reset email.";

    await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: input.userId },
        select: {
          id: true,
          tokenVersion: true,
          passwordResetJtiHash: true,
          role: true,
          vendorMembership: {
            select: {
              vendor: { select: { id: true, status: true } },
            },
          },
        },
      });

      if (!user || !input.jti || !user.passwordResetJtiHash) {
        throw new AppError(USED, 400);
      }

      const incomingHash = crypto.createHash("sha256").update(input.jti).digest("hex");
      const a = Buffer.from(incomingHash, "utf8");
      const b = Buffer.from(user.passwordResetJtiHash, "utf8");
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        throw new AppError(USED, 400);
      }

      if (
        typeof input.tokenVersion === "number" &&
        input.tokenVersion !== user.tokenVersion
      ) {
        throw new AppError(USED, 400);
      }

      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: input.passwordHash,
          tokenVersion: { increment: 1 },
          passwordResetJtiHash: null,
        },
      });
      await tx.userSession.deleteMany({ where: { userId: user.id } });

      const vendor = user.vendorMembership?.vendor;
      if (user.role === UserRole.VENDOR && vendor) {
        if (vendor.status === VendorStatus.BLACKLISTED) {
          // Password reset must not resurrect a blacklisted vendor.
        } else if (vendor.status === VendorStatus.PENDING) {
          await tx.vendor.update({
            where: { id: vendor.id },
            data: { status: VendorStatus.ACTIVE },
          });
        }
      }
    });

    const { invalidateTokenVersionCache } = await import("@/lib/auth-token.mts");
    invalidateTokenVersionCache(input.userId);
  }

  async incrementTokenVersion(userId: string): Promise<void> {
    await prisma.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
    });
    const { invalidateTokenVersionCache } = await import("@/lib/auth-token.mts");
    invalidateTokenVersionCache(userId);
  }

  async updatePassword(userId: string, hash: string): Promise<void> {
    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash: hash },
    });
  }

  async updateLastLogin(userId: string): Promise<void> {
    await prisma.user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
    });
  }

  async createVendorUser(data: {
    email: string;
    name: string;
    passwordHash: string;
    vendorId: string;
    isAdmin?: boolean;
  }) {
    return prisma.$transaction(async (tx) => {
      const vendor = await tx.vendor.findUnique({
        where: { id: data.vendorId },
        select: { organizationId: true },
      });
      if (!vendor) throw new Error("Vendor not found");

      const user = await tx.user.create({
        data: {
          email: data.email.toLowerCase().trim(),
          name: data.name,
          passwordHash: data.passwordHash,
          role: UserRole.VENDOR,
          isActive: true,
          organizationId: vendor.organizationId,
        },
        select: { id: true, email: true, name: true },
      });

      await tx.vendorMember.create({
        data: {
          vendorId: data.vendorId,
          userId: user.id,
          isAdmin: data.isAdmin ?? true,
        },
      });

      return user;
    });
  }

  async createBuyerUser(data: {
    email: string;
    name: string;
    passwordHash: string;
    buyerPermission: BuyerPermission;
    jobTitle?: string | null;
    organizationId: string;
  }) {
    return prisma.user.create({
      data: {
        email: data.email.toLowerCase().trim(),
        name: data.name,
        passwordHash: data.passwordHash,
        role: UserRole.BUYER,
        buyerPermission: data.buyerPermission,
        jobTitle: data.jobTitle ?? null,
        isActive: true,
        organizationId: data.organizationId,
      },
      select: buyerTeamSelect,
    });
  }

  async findUserRoleById(id: string): Promise<UserRole | null> {
    const user = await prisma.user.findUnique({
      where: { id },
      select: { role: true },
    });
    return user?.role ?? null;
  }

  async findVendorIdForUser(userId: string): Promise<string | null> {
    const member = await prisma.vendorMember.findUnique({
      where: { userId },
      select: { vendorId: true },
    });
    return member?.vendorId ?? null;
  }

  async getMfaUserState(userId: string) {
    return prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        passwordHash: true,
        tokenVersion: true,
        mfaEnabled: true,
        mfaSecretEnc: true,
        mfaBackupCodesHash: true,
        mfaVerifiedAt: true,
        lastLoginAt: true,
        buyerPermission: true,
        organizationId: true,
        vendorMembership: {
          select: {
            vendorId: true,
            vendor: {
              select: { id: true, status: true, organizationId: true },
            },
          },
        },
      },
    });
  }

  async saveMfaPendingSecret(userId: string, secretEnc: string): Promise<void> {
    await prisma.user.update({
      where: { id: userId },
      data: { mfaSecretEnc: secretEnc, mfaEnabled: false },
    });
  }

  async enableMfa(
    userId: string,
    secretEnc: string,
    backupHashes: string[],
  ): Promise<void> {
    await prisma.user.update({
      where: { id: userId },
      data: {
        mfaEnabled: true,
        mfaSecretEnc: secretEnc,
        mfaBackupCodesHash: backupHashes,
        mfaVerifiedAt: new Date(),
      },
    });
  }

  async disableMfa(userId: string): Promise<void> {
    await prisma.user.update({
      where: { id: userId },
      data: {
        mfaEnabled: false,
        mfaSecretEnc: null,
        mfaBackupCodesHash: Prisma.JsonNull,
        mfaVerifiedAt: null,
      },
    });
  }

  async updateMfaBackupCodes(
    userId: string,
    backupHashes: string[],
  ): Promise<void> {
    await prisma.user.update({
      where: { id: userId },
      data: { mfaBackupCodesHash: backupHashes },
    });
  }

  async consumeBackupCode(userId: string, codeHash: string): Promise<boolean> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { mfaBackupCodesHash: true },
    });
    const stored = user?.mfaBackupCodesHash;
    if (!Array.isArray(stored) || stored.length === 0) return false;

    const hashes = stored.filter((h): h is string => typeof h === "string");
    const index = hashes.indexOf(codeHash);
    if (index < 0) return false;

    hashes.splice(index, 1);
    await prisma.user.update({
      where: { id: userId },
      data: { mfaBackupCodesHash: hashes },
    });
    return true;
  }
}

export const authRepository = new AuthRepository();
