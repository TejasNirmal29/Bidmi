import type { Decimalish } from "./decimalish.mts";
import { minLineWarrantyMonths, computeComparableCommercialAmount } from "./quotation-math.mts";

export const VENDOR_EVALUATION_STATUS = {
  UNDER_EVALUATION: "UNDER_EVALUATION",
  QUALIFIED: "QUALIFIED",
  RANKED: "RANKED",
  AWARD_RECOMMENDED: "AWARD_RECOMMENDED",
  AWARDED: "AWARDED",
  REJECTED: "REJECTED",
  DISQUALIFIED: "DISQUALIFIED",
  NOT_SELECTED: "NOT_SELECTED",
} as const;

export type VendorEvaluationStatus =
  (typeof VENDOR_EVALUATION_STATUS)[keyof typeof VENDOR_EVALUATION_STATUS];

const SUBMITTED_STATUSES = new Set(["SUBMITTED", "REVISED"]);
const EXCLUDED_FROM_RANKING = new Set<string>([
  VENDOR_EVALUATION_STATUS.REJECTED,
  VENDOR_EVALUATION_STATUS.DISQUALIFIED,
]);

export type EvaluationQuotation = {
  vendorId: string;
  status: string;
  grandTotal: Decimalish;
  subtotalAmount?: Decimalish;
  deliveryLeadDays?: number | null;
  warrantyMonths?: number | null;
  isTechnicallyCompliant?: boolean | null;
  lines?: Array<{ warrantyMonths?: number | null; freightAmount?: Decimalish }>;
};

export type ExistingEvaluationRow = {
  vendorId: string;
  status?: string | null;
  rankPosition?: number | null;
  rankLabel?: string | null;
  technicalScore?: Decimalish;
  commercialScore?: Decimalish;
  totalScore?: Decimalish;
  evaluationNotes?: string | null;
  buyerRemarks?: string | null;
  rejectionReason?: string | null;
  disqualifyReason?: string | null;
  overrideReason?: string | null;
  isOverridden?: boolean | null;
  publishedAt?: Date | string | null;
};

export type EvaluatedRankingEntry = {
  vendorId: string;
  rankLabel: string;
  rankPosition: number;
  quotedAmount: number;
  deliveryDays?: number;
  warrantyMonths?: number;
  evaluationNotes?: string;
  technicalScore: number;
  commercialScore: number;
  totalScore: number;
  status: VendorEvaluationStatus;
  buyerRemarks?: string;
  rejectionReason?: string;
  disqualifyReason?: string;
  overrideReason?: string;
  isOverridden: boolean;
};

function minWarrantyFromQuotation(q: EvaluationQuotation): number | undefined {
  return minLineWarrantyMonths(
    q.lines ?? [],
    q.warrantyMonths != null ? Number(q.warrantyMonths) : undefined,
  );
}

export function computeTechnicalScore(
  quotation: EvaluationQuotation,
  requireTechnicalBid: boolean,
  manualScore?: number | null,
): number {
  if (manualScore != null && Number.isFinite(Number(manualScore))) {
    return Math.min(100, Math.max(0, Number(manualScore)));
  }

  if (requireTechnicalBid) {
    if (quotation.isTechnicallyCompliant === false) return 0;
    if (quotation.isTechnicallyCompliant === true) return 100;
    return 50;
  }

  return 90;
}

export function computeCommercialScoreMap(
  quotations: EvaluationQuotation[],
  comparisonMode: string = "GRAND_TOTAL",
): Map<string, number> {
  const submitted = quotations.filter((q) =>
    SUBMITTED_STATUSES.has(String(q.status ?? "")),
  );
  const prices = submitted
    .map((q) => computeComparableCommercialAmount(q, comparisonMode))
    .filter((price) => price > 0);
  const minPrice = prices.length ? Math.min(...prices) : 0;
  const map = new Map<string, number>();

  for (const quote of submitted) {
    const price = computeComparableCommercialAmount(quote, comparisonMode);
    if (!minPrice || price <= 0) {
      map.set(quote.vendorId, 0);
      continue;
    }
    const score = Math.round((minPrice / price) * 10000) / 100;
    map.set(quote.vendorId, Math.min(100, score));
  }

  return map;
}

export function computeTotalScore(
  technicalScore: number,
  commercialScore: number,
  technicalWeight = 40,
  commercialWeight = 60,
): number {
  const totalWeight = technicalWeight + commercialWeight || 100;
  const weighted =
    technicalScore * technicalWeight + commercialScore * commercialWeight;
  return Math.round((weighted / totalWeight) * 100) / 100;
}

export function buildEvaluatedRankings(input: {
  quotations: EvaluationQuotation[];
  existing?: ExistingEvaluationRow[];
  requireTechnicalBid?: boolean;
  technicalWeight?: number;
  commercialWeight?: number;
  commercialComparisonMode?: string;
  awardedVendorId?: string | null;
}): EvaluatedRankingEntry[] {
  const {
    quotations = [],
    existing = [],
    requireTechnicalBid = false,
    technicalWeight = 40,
    commercialWeight = 60,
    commercialComparisonMode = "GRAND_TOTAL",
    awardedVendorId,
  } = input;

  const existingByVendor = new Map(existing.map((row) => [row.vendorId, row]));
  const commercialScores = computeCommercialScoreMap(
    quotations,
    commercialComparisonMode,
  );
  const submitted = quotations.filter((q) =>
    SUBMITTED_STATUSES.has(String(q.status ?? "")),
  );

  const draftEntries: EvaluatedRankingEntry[] = submitted.map((quote) => {
    const prev = existingByVendor.get(quote.vendorId);
    const prevStatus = String(prev?.status ?? VENDOR_EVALUATION_STATUS.UNDER_EVALUATION);

    if (prevStatus === VENDOR_EVALUATION_STATUS.REJECTED) {
      return {
        vendorId: quote.vendorId,
        rankLabel: "-",
        rankPosition: 0,
        quotedAmount: computeComparableCommercialAmount(
          quote,
          commercialComparisonMode,
        ),
        deliveryDays: quote.deliveryLeadDays ? Number(quote.deliveryLeadDays) : undefined,
        warrantyMonths: minWarrantyFromQuotation(quote),
        evaluationNotes: prev?.evaluationNotes ?? undefined,
        technicalScore: Number(prev?.technicalScore) || 0,
        commercialScore: Number(prev?.commercialScore) || 0,
        totalScore: Number(prev?.totalScore) || 0,
        status: VENDOR_EVALUATION_STATUS.REJECTED,
        buyerRemarks: prev?.buyerRemarks ?? undefined,
        rejectionReason: prev?.rejectionReason ?? undefined,
        isOverridden: false,
      };
    }

    if (prevStatus === VENDOR_EVALUATION_STATUS.DISQUALIFIED) {
      return {
        vendorId: quote.vendorId,
        rankLabel: "-",
        rankPosition: 0,
        quotedAmount: computeComparableCommercialAmount(
          quote,
          commercialComparisonMode,
        ),
        deliveryDays: quote.deliveryLeadDays ? Number(quote.deliveryLeadDays) : undefined,
        warrantyMonths: minWarrantyFromQuotation(quote),
        evaluationNotes: prev?.evaluationNotes ?? undefined,
        technicalScore: 0,
        commercialScore: 0,
        totalScore: 0,
        status: VENDOR_EVALUATION_STATUS.DISQUALIFIED,
        buyerRemarks: prev?.buyerRemarks ?? undefined,
        disqualifyReason: prev?.disqualifyReason ?? undefined,
        isOverridden: false,
      };
    }

    const technicalScore = computeTechnicalScore(
      quote,
      requireTechnicalBid,
      prev?.technicalScore != null ? Number(prev.technicalScore) : null,
    );
    const commercialScore = commercialScores.get(quote.vendorId) ?? 0;
    const totalScore = computeTotalScore(
      technicalScore,
      commercialScore,
      technicalWeight,
      commercialWeight,
    );

    let status: VendorEvaluationStatus = VENDOR_EVALUATION_STATUS.QUALIFIED;
    if (awardedVendorId === quote.vendorId) {
      status = VENDOR_EVALUATION_STATUS.AWARDED;
    } else if (awardedVendorId && awardedVendorId !== quote.vendorId) {
      status = VENDOR_EVALUATION_STATUS.NOT_SELECTED;
    } else if (technicalScore <= 0 && requireTechnicalBid) {
      status = VENDOR_EVALUATION_STATUS.DISQUALIFIED;
    } else {
      status = VENDOR_EVALUATION_STATUS.RANKED;
    }

    return {
      vendorId: quote.vendorId,
      rankLabel: "—",
      rankPosition: 0,
        quotedAmount: computeComparableCommercialAmount(
          quote,
          commercialComparisonMode,
        ),
      deliveryDays: quote.deliveryLeadDays ? Number(quote.deliveryLeadDays) : undefined,
      warrantyMonths: minWarrantyFromQuotation(quote),
      evaluationNotes: prev?.evaluationNotes ?? undefined,
      technicalScore,
      commercialScore,
      totalScore,
      status,
      buyerRemarks: prev?.buyerRemarks ?? undefined,
      overrideReason: prev?.overrideReason ?? undefined,
      isOverridden: Boolean(prev?.isOverridden),
    };
  });

  const rankable = draftEntries.filter(
    (entry) => !EXCLUDED_FROM_RANKING.has(entry.status),
  );

  const overridden = rankable
    .filter((entry) => entry.isOverridden)
    .sort(
      (a, b) =>
        (existingByVendor.get(a.vendorId)?.rankPosition ?? 999) -
        (existingByVendor.get(b.vendorId)?.rankPosition ?? 999),
    );

  const autoRankable = rankable
    .filter((entry) => !entry.isOverridden)
    .sort((a, b) => {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      const priceA = a.quotedAmount || Number.POSITIVE_INFINITY;
      const priceB = b.quotedAmount || Number.POSITIVE_INFINITY;
      if (priceA !== priceB) return priceA - priceB;
      const delA = a.deliveryDays ?? Number.POSITIVE_INFINITY;
      const delB = b.deliveryDays ?? Number.POSITIVE_INFINITY;
      if (delA !== delB) return delA - delB;
      return (b.warrantyMonths ?? 0) - (a.warrantyMonths ?? 0);
    });

  const ordered = [...overridden, ...autoRankable];
  let position = 1;

  for (const entry of ordered) {
    const prev = existingByVendor.get(entry.vendorId);
    entry.rankPosition = entry.isOverridden
      ? Number(prev?.rankPosition ?? position)
      : position;
    entry.rankLabel = `L${entry.rankPosition}`;
    if (
      entry.status === VENDOR_EVALUATION_STATUS.RANKED &&
      entry.rankPosition === 1 &&
      !awardedVendorId
    ) {
      entry.status = VENDOR_EVALUATION_STATUS.AWARD_RECOMMENDED;
    }
    position += 1;
  }

  return draftEntries.sort((a, b) => {
    if (a.rankPosition === 0 && b.rankPosition === 0) return 0;
    if (a.rankPosition === 0) return 1;
    if (b.rankPosition === 0) return -1;
    return a.rankPosition - b.rankPosition;
  });
}

export function sortByRankPosition<
  T extends { rankPosition?: number | null; rankLabel?: string | null },
>(entries: T[]): T[] {
  return [...entries].sort((a, b) => {
    const posA = Number(a.rankPosition) || parseRankOrder(String(a.rankLabel ?? ""));
    const posB = Number(b.rankPosition) || parseRankOrder(String(b.rankLabel ?? ""));
    if (posA !== posB) return posA - posB;
    return 0;
  });
}

function parseRankOrder(rankLabel: string): number {
  const match = /^L(\d+)$/i.exec(String(rankLabel ?? "").trim());
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

export function getTopRanked<
  T extends { rankPosition?: number | null; status?: string | null; vendorId?: string },
>(entries: T[] = []): T | undefined {
  return sortByRankPosition(
    entries.filter(
      (entry) =>
        !EXCLUDED_FROM_RANKING.has(String(entry.status ?? "")) &&
        Number(entry.rankPosition) > 0,
    ),
  )[0];
}
