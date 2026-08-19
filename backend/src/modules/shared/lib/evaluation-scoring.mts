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

function isTechnicallyDisqualified(
  quotation: EvaluationQuotation,
  requireTechnicalBid: boolean,
): boolean {
  return requireTechnicalBid && quotation.isTechnicallyCompliant === false;
}

export function buildEvaluatedRankings(input: {
  quotations: EvaluationQuotation[];
  existing?: ExistingEvaluationRow[];
  requireTechnicalBid?: boolean;
  commercialComparisonMode?: string;
  awardedVendorId?: string | null;
}): EvaluatedRankingEntry[] {
  const {
    quotations = [],
    existing = [],
    requireTechnicalBid = false,
    commercialComparisonMode = "GRAND_TOTAL",
    awardedVendorId,
  } = input;

  const existingByVendor = new Map(existing.map((row) => [row.vendorId, row]));
  const submitted = quotations.filter((q) =>
    SUBMITTED_STATUSES.has(String(q.status ?? "")),
  );

  const draftEntries: EvaluatedRankingEntry[] = submitted.map((quote) => {
    const prev = existingByVendor.get(quote.vendorId);
    const prevStatus = String(prev?.status ?? VENDOR_EVALUATION_STATUS.UNDER_EVALUATION);
    const quotedAmount = computeComparableCommercialAmount(
      quote,
      commercialComparisonMode,
    );
    const base = {
      vendorId: quote.vendorId,
      rankLabel: "-",
      rankPosition: 0,
      quotedAmount,
      deliveryDays: quote.deliveryLeadDays ? Number(quote.deliveryLeadDays) : undefined,
      warrantyMonths: minWarrantyFromQuotation(quote),
      evaluationNotes: prev?.evaluationNotes ?? undefined,
      buyerRemarks: prev?.buyerRemarks ?? undefined,
      isOverridden: false,
    };

    if (prevStatus === VENDOR_EVALUATION_STATUS.REJECTED) {
      return {
        ...base,
        status: VENDOR_EVALUATION_STATUS.REJECTED,
        rejectionReason: prev?.rejectionReason ?? undefined,
      };
    }

    if (
      prevStatus === VENDOR_EVALUATION_STATUS.DISQUALIFIED ||
      isTechnicallyDisqualified(quote, requireTechnicalBid)
    ) {
      return {
        ...base,
        status: VENDOR_EVALUATION_STATUS.DISQUALIFIED,
        disqualifyReason:
          prev?.disqualifyReason ??
          (isTechnicallyDisqualified(quote, requireTechnicalBid)
            ? "Technical bid is not compliant"
            : undefined),
      };
    }

    let status: VendorEvaluationStatus = VENDOR_EVALUATION_STATUS.RANKED;
    if (awardedVendorId === quote.vendorId) {
      status = VENDOR_EVALUATION_STATUS.AWARDED;
    } else if (awardedVendorId && awardedVendorId !== quote.vendorId) {
      status = VENDOR_EVALUATION_STATUS.NOT_SELECTED;
    }

    return {
      ...base,
      rankLabel: "—",
      status,
      overrideReason: prev?.overrideReason ?? undefined,
      isOverridden: Boolean(prev?.isOverridden),
    };
  });

  const rankable = draftEntries.filter(
    (entry) => !EXCLUDED_FROM_RANKING.has(entry.status),
  );

  const autoRankable = rankable
    .filter((entry) => !entry.isOverridden)
    .sort(compareCommercialRank);

  const overridden = rankable
    .filter((entry) => entry.isOverridden)
    .sort(
      (a, b) =>
        (existingByVendor.get(a.vendorId)?.rankPosition ?? 999) -
        (existingByVendor.get(b.vendorId)?.rankPosition ?? 999),
    );

  const ordered = insertOverriddenRanks(autoRankable, overridden, existingByVendor);
  assignTiedRanks(ordered);

  for (const entry of ordered) {
    if (
      entry.status === VENDOR_EVALUATION_STATUS.RANKED &&
      entry.rankPosition === 1 &&
      !awardedVendorId
    ) {
      entry.status = VENDOR_EVALUATION_STATUS.AWARD_RECOMMENDED;
    }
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

function compareCommercialRank(
  a: EvaluatedRankingEntry,
  b: EvaluatedRankingEntry,
): number {
  const priceA = a.quotedAmount || Number.POSITIVE_INFINITY;
  const priceB = b.quotedAmount || Number.POSITIVE_INFINITY;
  if (priceA !== priceB) return priceA - priceB;
  const delA = a.deliveryDays ?? Number.POSITIVE_INFINITY;
  const delB = b.deliveryDays ?? Number.POSITIVE_INFINITY;
  if (delA !== delB) return delA - delB;
  return (b.warrantyMonths ?? 0) - (a.warrantyMonths ?? 0);
}

function insertOverriddenRanks(
  autoOrdered: EvaluatedRankingEntry[],
  overridden: EvaluatedRankingEntry[],
  existingByVendor: Map<string, ExistingEvaluationRow>,
): EvaluatedRankingEntry[] {
  const list = [...autoOrdered];
  for (const entry of overridden) {
    const desired = Math.max(
      1,
      Number(existingByVendor.get(entry.vendorId)?.rankPosition ?? 1),
    );
    const idx = Math.min(desired - 1, list.length);
    list.splice(idx, 0, entry);
  }
  return list;
}

function amountsEqual(a: number, b: number): boolean {
  return Math.round(a) === Math.round(b);
}

/** Same quoted amount shares L; next distinct amount skips (1, 1, 3). */
function assignTiedRanks(ordered: EvaluatedRankingEntry[]): void {
  for (let i = 0; i < ordered.length; i += 1) {
    const prev = ordered[i - 1];
    const curr = ordered[i];
    if (prev && amountsEqual(prev.quotedAmount, curr.quotedAmount)) {
      curr.rankPosition = prev.rankPosition;
    } else {
      curr.rankPosition = i + 1;
    }
    curr.rankLabel = `L${curr.rankPosition}`;
  }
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
