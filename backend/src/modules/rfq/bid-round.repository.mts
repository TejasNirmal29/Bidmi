import { prisma } from "@/lib/prisma.mts";

type BidRoundStatus =
  | "OPEN"
  | "SUBMISSION_CLOSED"
  | "EVALUATION"
  | "COMPLETED"
  | "ARCHIVED";

export const bidRoundRepository = {
  async ensureInitialRound(rfqId: string, openedAt = new Date()) {
    const existing = await prisma.bidRound.findUnique({
      where: { rfqId_roundNumber: { rfqId, roundNumber: 1 } },
    });
    if (existing) return existing;

    return prisma.bidRound.create({
      data: {
        rfqId,
        roundNumber: 1,
        status: "OPEN",
        openedAt,
      },
    });
  },

  async findByRfq(rfqId: string) {
    return prisma.bidRound.findMany({
      where: { rfqId },
      orderBy: { roundNumber: "asc" },
    });
  },

  async findCurrent(rfqId: string, roundNumber: number) {
    return prisma.bidRound.findUnique({
      where: { rfqId_roundNumber: { rfqId, roundNumber } },
    });
  },

  async updateRoundStatus(
    rfqId: string,
    roundNumber: number,
    data: {
      status: BidRoundStatus;
      closedAt?: Date;
      evaluationCompletedAt?: Date;
      awardedVendorId?: string | null;
      awardedAt?: Date | null;
    },
  ) {
    return prisma.bidRound.updateMany({
      where: { rfqId, roundNumber },
      data,
    });
  },

  async archiveRound(
    rfqId: string,
    roundNumber: number,
    data: {
      status?: BidRoundStatus;
      closedAt?: Date;
      awardedVendorId?: string | null;
      awardedAt?: Date | null;
      evaluationCompletedAt?: Date | null;
    },
  ) {
    return prisma.bidRound.update({
      where: { rfqId_roundNumber: { rfqId, roundNumber } },
      data: {
        status: data.status ?? "ARCHIVED",
        closedAt: data.closedAt ?? new Date(),
        awardedVendorId: data.awardedVendorId,
        awardedAt: data.awardedAt,
        evaluationCompletedAt: data.evaluationCompletedAt,
      },
    });
  },

  async createRound(data: {
    rfqId: string;
    roundNumber: number;
    submissionDeadline?: Date | null;
    reopenReason?: string;
    reopenedByUserId?: string;
    isBafoRound?: boolean;
  }) {
    return prisma.bidRound.create({
      data: {
        rfqId: data.rfqId,
        roundNumber: data.roundNumber,
        status: "OPEN",
        submissionDeadline: data.submissionDeadline,
        reopenReason: data.reopenReason,
        reopenedByUserId: data.reopenedByUserId,
        isBafoRound: data.isBafoRound ?? false,
      },
    });
  },
};
