import { prisma } from "@/lib/prisma.mts";
import { Prisma, UserRole, VendorStatus } from "@prisma/client";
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
}

export const authRepository = new AuthRepository();
