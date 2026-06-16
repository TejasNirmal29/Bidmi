import { minLineWarrantyMonths } from "@utils/vendor/format";

export function parseRankOrder(rankLabel) {
  const match = /^L(\d+)$/i.exec(String(rankLabel ?? "").trim());
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

export function sortRankingRows(rows = []) {
  return [...rows].sort((a, b) => {
    const orderA = parseRankOrder(a.rankLabel);
    const orderB = parseRankOrder(b.rankLabel);
    if (orderA !== orderB) return orderA - orderB;
    return Number(a.quotedAmount) - Number(b.quotedAmount);
  });
}

export function buildRankingRowsFromQuotations(quotations = [], existingNotes = {}) {
  const submitted = (quotations ?? []).filter((q) =>
    ["SUBMITTED", "REVISED"].includes(q.status),
  );

  const sorted = [...submitted].sort((a, b) => {
    const priceA = Number(a.grandTotal) || Number.POSITIVE_INFINITY;
    const priceB = Number(b.grandTotal) || Number.POSITIVE_INFINITY;
    if (priceA !== priceB) return priceA - priceB;

    const delA = Number(a.deliveryLeadDays) || Number.POSITIVE_INFINITY;
    const delB = Number(b.deliveryLeadDays) || Number.POSITIVE_INFINITY;
    if (delA !== delB) return delA - delB;

    const warA = minLineWarrantyMonths(a) ?? 0;
    const warB = minLineWarrantyMonths(b) ?? 0;
    return warB - warA;
  });

  return sorted.map((q, index) => ({
    key: q.vendorId,
    vendorId: q.vendorId,
    vendorName: q.vendor?.tradingName ?? q.vendorId,
    rankLabel: `L${index + 1}`,
    quotedAmount: Number(q.grandTotal) || 0,
    deliveryDays: q.deliveryLeadDays ?? undefined,
    warrantyMonths: minLineWarrantyMonths(q),
    evaluationNotes: existingNotes[q.vendorId] ?? "",
  }));
}

export function enrichRankingsWithRfqVendors(rankings = [], rfq) {
  if (!rankings.length || !rfq) return rankings;

  const vendorNameById = Object.fromEntries(
    [
      ...(rfq.invitedVendors ?? []).map((entry) => [
        entry.vendorId ?? entry.vendor?.id,
        entry.vendor?.tradingName,
      ]),
      ...(rfq.quotations ?? []).map((quote) => [
        quote.vendorId,
        quote.vendor?.tradingName,
      ]),
    ].filter(([vendorId]) => vendorId),
  );

  return rankings.map((ranking) => ({
    ...ranking,
    vendor:
      ranking.vendor ??
      (vendorNameById[ranking.vendorId]
        ? { tradingName: vendorNameById[ranking.vendorId] }
        : null),
  }));
}

export function mapSavedRankingsToRows(rankings = []) {
  return sortRankingRows(
    rankings.map((r) => ({
      key: r.vendorId,
      vendorId: r.vendorId,
      vendorName: r.vendor?.tradingName ?? r.vendorId,
      rankLabel: r.rankLabel,
      quotedAmount: Number(r.quotedAmount) || 0,
      deliveryDays: r.deliveryDays,
      warrantyMonths: r.warrantyMonths,
      evaluationNotes: r.evaluationNotes ?? "",
    })),
  );
}

export function getL1Ranking(rows = []) {
  const l1 = rows.find((r) => /^L1$/i.test(String(r.rankLabel ?? "")));
  if (l1) return l1;
  return sortRankingRows(rows)[0];
}

export function rankingLabelForVendor(rows, vendorId) {
  const row = rows.find((r) => r.vendorId === vendorId);
  return row?.rankLabel ?? null;
}
