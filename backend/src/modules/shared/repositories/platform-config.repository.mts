import { prisma } from "@/lib/prisma.mts";

export const platformConfigRepository = {
  async ensureRow() {
    await prisma.platformConfig.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1 },
    });
  },

  async get() {
    return prisma.platformConfig.findUnique({
      where: { id: 1 },
      select: {
        rfqCodePrefix: true,
        poCodePrefix: true,
        vendorCodePrefix: true,
        quotationCodePrefix: true,
        defaultNegotiationMaxRounds: true,
      },
    });
  },

  async getMfaPolicy() {
    const row = await prisma.platformConfig.findUnique({
      where: { id: 1 },
      select: {
        requireMfaBuyers: true,
        requireMfaVendors: true,
      },
    });
    return {
      requireMfaBuyers: row?.requireMfaBuyers ?? false,
      requireMfaVendors: row?.requireMfaVendors ?? false,
    };
  },

  async updateMfaPolicy(data: {
    requireMfaBuyers: boolean;
    requireMfaVendors: boolean;
  }) {
    return prisma.platformConfig.upsert({
      where: { id: 1 },
      update: data,
      create: {
        id: 1,
        ...data,
      },
      select: {
        requireMfaBuyers: true,
        requireMfaVendors: true,
      },
    });
  },
};
