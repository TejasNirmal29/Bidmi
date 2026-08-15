import type { Decimalish } from "@/modules/shared/lib/decimalish.mts";
import { prisma } from "@/lib/prisma.mts";
import { VENDOR_SUMMARY_SELECT } from "@/modules/shared/prisma/selects.mts";
import type { VendorEvaluationStatus } from "@/modules/shared/lib/evaluation-scoring.mts";
import type {
  SaveBidRankingsDtoType,
  UpsertEvaluatedRankingsDtoType,
} from "./dto.mts";

type RankingRow = {
  id: string;
  rfqId: string;
  vendorId: string;
  bidRoundNumber: number;
  rankLabel: string;
  rankPosition: number | null;
  quotedAmount: Decimalish;
  deliveryDays: number | null;
  warrantyMonths: number | null;
  evaluationNotes: string | null;
  technicalScore: Decimalish;
  commercialScore: Decimalish;
  totalScore: Decimalish;
  status: string;
  buyerRemarks: string | null;
  rejectionReason: string | null;
  disqualifyReason: string | null;
  overrideReason: string | null;
  isOverridden: boolean;
  evaluatedAt: Date | null;
  evaluatedByUserId: string | null;
  publishedAt: Date | null;
};

const RANKING_SELECT = {
  id: true,
  rfqId: true,
  vendorId: true,
  bidRoundNumber: true,
  rankLabel: true,
  rankPosition: true,
  quotedAmount: true,
  deliveryDays: true,
  warrantyMonths: true,
  evaluationNotes: true,
  technicalScore: true,
  commercialScore: true,
  totalScore: true,
  status: true,
  buyerRemarks: true,
  rejectionReason: true,
  disqualifyReason: true,
  overrideReason: true,
  isOverridden: true,
  evaluatedAt: true,
  evaluatedByUserId: true,
  publishedAt: true,
} as const;

function rankingKey(
  rfqId: string,
  vendorId: string,
  bidRoundNumber: number,
) {
  return {
    rfqId_vendorId_bidRoundNumber: { rfqId, vendorId, bidRoundNumber },
  };
}

async function attachVendors<T extends RankingRow>(rows: T[]) {
  if (!rows.length) return rows;

  const vendorIds = [...new Set(rows.map((row) => row.vendorId))];
  const vendors = await prisma.vendor.findMany({
    where: { id: { in: vendorIds } },
    select: VENDOR_SUMMARY_SELECT,
  });
  const vendorById = new Map(vendors.map((vendor) => [vendor.id, vendor]));

  return rows.map((row) => ({
    ...row,
    vendor: vendorById.get(row.vendorId) ?? null,
  }));
}

export const bidRankingRepository = {
  async upsertMany(
    rfqId: string,
    bidRoundNumber: number,
    dto: SaveBidRankingsDtoType,
  ) {
    return prisma.$transaction(
      dto.rankings.map((r) =>
        prisma.bidRanking.upsert({
          where: rankingKey(rfqId, r.vendorId, bidRoundNumber),
          create: { rfqId, bidRoundNumber, ...r },
          update: {
            rankLabel: r.rankLabel,
            rankPosition: r.rankPosition,
            quotedAmount: r.quotedAmount,
            deliveryDays: r.deliveryDays,
            warrantyMonths: r.warrantyMonths,
            evaluationNotes: r.evaluationNotes,
          },
        }),
      ),
    );
  },

  async upsertEvaluatedMany(
    rfqId: string,
    bidRoundNumber: number,
    dto: UpsertEvaluatedRankingsDtoType,
    evaluatedByUserId?: string,
  ) {
    const now = new Date();
    return prisma.$transaction(
      dto.rankings.map((row) =>
        prisma.bidRanking.upsert({
          where: rankingKey(rfqId, row.vendorId, bidRoundNumber),
          create: {
            rfqId,
            bidRoundNumber,
            vendorId: row.vendorId,
            rankLabel: row.rankLabel,
            rankPosition: row.rankPosition,
            quotedAmount: row.quotedAmount,
            deliveryDays: row.deliveryDays,
            warrantyMonths: row.warrantyMonths,
            evaluationNotes: row.evaluationNotes,
            technicalScore: row.technicalScore,
            commercialScore: row.commercialScore,
            totalScore: row.totalScore,
            status: row.status as VendorEvaluationStatus,
            buyerRemarks: row.buyerRemarks,
            rejectionReason: row.rejectionReason,
            disqualifyReason: row.disqualifyReason,
            overrideReason: row.overrideReason,
            isOverridden: row.isOverridden ?? false,
            evaluatedAt: now,
            evaluatedByUserId,
          },
          update: {
            rankLabel: row.rankLabel,
            rankPosition: row.rankPosition,
            quotedAmount: row.quotedAmount,
            deliveryDays: row.deliveryDays,
            warrantyMonths: row.warrantyMonths,
            evaluationNotes: row.evaluationNotes,
            technicalScore: row.technicalScore,
            commercialScore: row.commercialScore,
            totalScore: row.totalScore,
            status: row.status as VendorEvaluationStatus,
            buyerRemarks: row.buyerRemarks,
            rejectionReason: row.rejectionReason,
            disqualifyReason: row.disqualifyReason,
            overrideReason: row.overrideReason,
            isOverridden: row.isOverridden ?? false,
            evaluatedAt: now,
            evaluatedByUserId,
          },
        }),
      ),
    );
  },

  async findByRfq(rfqId: string, bidRoundNumber?: number) {
    const rows = await prisma.bidRanking.findMany({
      where: {
        rfqId,
        ...(bidRoundNumber != null ? { bidRoundNumber } : {}),
      },
      select: RANKING_SELECT,
      orderBy: [{ rankPosition: "asc" }, { quotedAmount: "asc" }],
    });

    return attachVendors(rows);
  },

  async findForVendor(
    rfqId: string,
    vendorId: string,
    bidRoundNumber: number,
  ) {
    const row = await prisma.bidRanking.findUnique({
      where: rankingKey(rfqId, vendorId, bidRoundNumber),
      select: RANKING_SELECT,
    });
    if (!row) return null;
    const [withVendor] = await attachVendors([row]);
    return withVendor ?? null;
  },

  async findPublishedForVendor(
    rfqId: string,
    vendorId: string,
    bidRoundNumber: number,
  ) {
    const row = await this.findForVendor(rfqId, vendorId, bidRoundNumber);
    if (!row?.publishedAt) return null;
    return row;
  },

  async updateVendorEvaluation(
    rfqId: string,
    vendorId: string,
    bidRoundNumber: number,
    data: {
      status?: VendorEvaluationStatus;
      rejectionReason?: string;
      disqualifyReason?: string;
      buyerRemarks?: string;
      overrideReason?: string;
      rankPosition?: number;
      rankLabel?: string;
      isOverridden?: boolean;
      technicalScore?: number;
      commercialScore?: number;
      totalScore?: number;
      quotedAmount?: number;
      deliveryDays?: number;
      warrantyMonths?: number;
      evaluatedByUserId?: string;
    },
  ) {
    return prisma.bidRanking.upsert({
      where: rankingKey(rfqId, vendorId, bidRoundNumber),
      create: {
        rfqId,
        bidRoundNumber,
        vendorId,
        rankLabel: data.rankLabel ?? "-",
        rankPosition: data.rankPosition ?? 0,
        quotedAmount: data.quotedAmount ?? 0,
        deliveryDays: data.deliveryDays,
        warrantyMonths: data.warrantyMonths,
        status: (data.status ?? "UNDER_EVALUATION") as VendorEvaluationStatus,
        rejectionReason: data.rejectionReason,
        disqualifyReason: data.disqualifyReason,
        buyerRemarks: data.buyerRemarks,
        overrideReason: data.overrideReason,
        isOverridden: data.isOverridden ?? false,
        technicalScore: data.technicalScore,
        commercialScore: data.commercialScore,
        totalScore: data.totalScore,
        evaluatedAt: new Date(),
        evaluatedByUserId: data.evaluatedByUserId,
      },
      update: {
        ...data,
        status: data.status as VendorEvaluationStatus | undefined,
        evaluatedAt: new Date(),
      },
    });
  },

  async markPublished(rfqId: string, bidRoundNumber: number) {
    const now = new Date();
    await prisma.bidRanking.updateMany({
      where: {
        rfqId,
        bidRoundNumber,
        status: {
          notIn: ["REJECTED", "DISQUALIFIED"],
        },
      },
      data: { publishedAt: now },
    });
    return now;
  },

  async markAwardOutcomes(
    rfqId: string,
    bidRoundNumber: number,
    awardedVendorId: string,
  ) {
    await prisma.bidRanking.updateMany({
      where: { rfqId, bidRoundNumber, vendorId: awardedVendorId },
      data: { status: "AWARDED" },
    });
    await prisma.bidRanking.updateMany({
      where: {
        rfqId,
        bidRoundNumber,
        vendorId: { not: awardedVendorId },
        status: { notIn: ["REJECTED", "DISQUALIFIED"] },
      },
      data: { status: "NOT_SELECTED" },
    });
  },
};
