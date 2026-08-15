import type { Decimalish } from "./decimalish.mts";
import { minLineWarrantyMonths } from "./quotation-math.mts";

export type QuotationForRanking = {
  vendorId: string;
  status: string;
  grandTotal: Decimalish;
  deliveryLeadDays?: number | null;
  warrantyMonths?: number | null;
  lines?: Array<{ warrantyMonths?: number | null }>;
  vendor?: { tradingName?: string | null };
};

export type RankingEntryInput = {
  vendorId: string;
  rankLabel: string;
  quotedAmount: number;
  deliveryDays?: number;
  warrantyMonths?: number;
  evaluationNotes?: string;
};

function minWarrantyFromQuotation(q: QuotationForRanking): number | undefined {
  return minLineWarrantyMonths(
    q.lines ?? [],
    q.warrantyMonths != null ? Number(q.warrantyMonths) : undefined,
  );
}

/** Lowest price first (L1). Tie-break: faster delivery, then longer warranty. */
export function buildRankingsFromQuotations(
  quotations: QuotationForRanking[] = [],
  existingNotes: Map<string, string> = new Map(),
): RankingEntryInput[] {
  const submitted = quotations.filter((q) =>
    ["SUBMITTED", "REVISED"].includes(String(q.status ?? "")),
  );

  const sorted = [...submitted].sort((a, b) => {
    const priceA = Number(a.grandTotal) || Number.POSITIVE_INFINITY;
    const priceB = Number(b.grandTotal) || Number.POSITIVE_INFINITY;
    if (priceA !== priceB) return priceA - priceB;

    const delA = Number(a.deliveryLeadDays) || Number.POSITIVE_INFINITY;
    const delB = Number(b.deliveryLeadDays) || Number.POSITIVE_INFINITY;
    if (delA !== delB) return delA - delB;

    const warA = minWarrantyFromQuotation(a) ?? 0;
    const warB = minWarrantyFromQuotation(b) ?? 0;
    return warB - warA;
  });

  return sorted.map((q, index) => ({
    vendorId: q.vendorId,
    rankLabel: `L${index + 1}`,
    quotedAmount: Number(q.grandTotal) || 0,
    deliveryDays: q.deliveryLeadDays ? Number(q.deliveryLeadDays) : undefined,
    warrantyMonths: minWarrantyFromQuotation(q),
    evaluationNotes: existingNotes.get(q.vendorId) || undefined,
  }));
}

export function parseRankOrder(rankLabel: string): number {
  const match = /^L(\d+)$/i.exec(String(rankLabel ?? "").trim());
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

export function sortRankingEntries<T extends { rankLabel?: string; quotedAmount?: Decimalish }>(
  entries: T[],
): T[] {
  return [...entries].sort((a, b) => {
    const orderA = parseRankOrder(String(a.rankLabel ?? ""));
    const orderB = parseRankOrder(String(b.rankLabel ?? ""));
    if (orderA !== orderB) return orderA - orderB;
    return Number(a.quotedAmount) - Number(b.quotedAmount);
  });
}

export function getL1Ranking<
  T extends { rankLabel?: string; vendorId?: string },
>(rankings: T[] = []): T | undefined {
  const l1 = rankings.find((r) => /^L1$/i.test(String(r.rankLabel ?? "")));
  if (l1) return l1;
  return sortRankingEntries(
    rankings as Array<T & { quotedAmount?: Decimalish }>,
  )[0];
}
