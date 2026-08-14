import { prisma } from "@/lib/prisma.mts";
import { Prisma, UserRole, VendorStatus, BuyerPermission } from "@prisma/client";
import { REFRESH_TOKEN_EXPIRY_SECONDS } from "@/constants/main.mts";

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
      supplyCategory: string;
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
          supplyCategory: true,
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
  async findBuyerByEmail(email: string): Promise<BuyerRecord | null> {
    return prisma.user.findFirst({
      where: {
        email: email.toLowerCase().trim(),
        role: UserRole.BUYER,
      },
      select: buyerSelect,
    });
  }

  async findVendorByEmail(email: string): Promise<VendorUserRecord | null> {
    return prisma.user.findFirst({
      where: {
        email: email.toLowerCase().trim(),
        role: UserRole.VENDOR,
      },
      select: vendorSelect,
    }) as Promise<VendorUserRecord | null>;
  }

  async findAdminByEmail(email: string): Promise<BuyerRecord | null> {
    return prisma.user.findFirst({
      where: {
        email: email.toLowerCase().trim(),
        role: UserRole.BUYER,
        buyerPermission: "PROCUREMENT_ADMIN",
        isActive: true,
      },
      select: buyerSelect,
    });
  }

  async findUserById(id: string): Promise<BuyerRecord | null> {
    return prisma.user.findFirst({
      where: { id, role: UserRole.BUYER },
      select: buyerSelect,
    });
  }

  async findVendorUserById(id: string): Promise<VendorUserRecord | null> {
    return prisma.user.findFirst({
      where: { id, role: UserRole.VENDOR },
      select: vendorSelect,
    }) as Promise<VendorUserRecord | null>;
  }

  async listBuyerTeam(): Promise<BuyerTeamRecord[]> {
    return prisma.user.findMany({
      where: { role: UserRole.BUYER, isActive: true },
      select: buyerTeamSelect,
      orderBy: [{ buyerPermission: "asc" }, { name: "asc" }],
    }) as Promise<BuyerTeamRecord[]>;
  }

  async findBuyerTeamMemberById(id: string): Promise<BuyerTeamRecord | null> {
    return prisma.user.findFirst({
      where: { id, role: UserRole.BUYER },
      select: buyerTeamSelect,
    }) as Promise<BuyerTeamRecord | null>;
  }

  async updateBuyerTeamMember(
    id: string,
    data: {
      name?: string;
      jobTitle?: string | null;
      buyerPermission?: BuyerPermission;
    },
  ) {
    return prisma.user.update({
      where: { id },
      data,
      select: buyerTeamSelect,
    });
  }

  async updateBuyerPermission(
    id: string,
    buyerPermission: BuyerPermission,
  ): Promise<void> {
    await prisma.user.update({
      where: { id },
      data: { buyerPermission },
    });
  }

  async deactivateBuyerTeamMember(id: string): Promise<BuyerTeamRecord> {
    const updated = await prisma.user.update({
      where: { id },
      data: { isActive: false, tokenVersion: { increment: 1 } },
      select: buyerTeamSelect,
    });
    await prisma.userSession.deleteMany({ where: { userId: id } });
    return updated as BuyerTeamRecord;
  }

  async countActiveBuyerAdmins(excludeUserId?: string): Promise<number> {
    return prisma.user.count({
      where: {
        role: UserRole.BUYER,
        isActive: true,
        buyerPermission: "PROCUREMENT_ADMIN",
        ...(excludeUserId ? { NOT: { id: excludeUserId } } : {}),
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
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_EXPIRY_SECONDS * 1000),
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
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_EXPIRY_SECONDS * 1000),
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
      const user = await tx.user.create({
        data: {
          email: data.email.toLowerCase().trim(),
          name: data.name,
          passwordHash: data.passwordHash,
          role: UserRole.VENDOR,
          isActive: true,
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
        buyerPermission: true,
        vendorMembership: {
          select: { vendorId: true, vendor: { select: { id: true, status: true } } },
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
