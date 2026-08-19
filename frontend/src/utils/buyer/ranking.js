import { minLineWarrantyMonths } from "@utils/vendor/format";
import { resolveCommercialComparisonConfig } from "@utils/rfq/commercial-comparison";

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

export function comparableCommercialAmount(quote, mode = "GRAND_TOTAL") {
  const grandTotal = Number(quote.grandTotal) || 0;
  const sub = Number(quote.subtotalAmount) || 0;
  const freightTotal = (quote.lines ?? []).reduce(
    (sum, line) => sum + (Number(line.freightAmount) || 0),
    0,
  );
  const { mode: resolvedMode } = resolveCommercialComparisonConfig(mode);

  if (resolvedMode === "EX_GST_EXCLUDING_FREIGHT") {
    return Math.round(sub);
  }
  if (resolvedMode === "INCL_GST_EXCLUDING_FREIGHT") {
    return Math.round(grandTotal - freightTotal);
  }
  if (resolvedMode === "LANDED_COST") {
    return Math.round(sub + freightTotal);
  }
  return Math.round(grandTotal);
}

/** One submitted quote per vendor (single bidding window). */
export function quotePerVendor(quotations = []) {
  const submitted = (quotations ?? []).filter((q) =>
    ["SUBMITTED", "REVISED"].includes(q.status),
  );
  const byVendor = new Map();
  for (const quote of submitted) {
    if (!byVendor.has(quote.vendorId)) {
      byVendor.set(quote.vendorId, quote);
    }
  }
  return [...byVendor.values()];
}

export function buildRankingRowsFromQuotations(
  quotations = [],
  existingNotes = {},
  comparisonMode = "GRAND_TOTAL",
) {
  const vendorQuotes = quotePerVendor(quotations);

  const sorted = [...vendorQuotes].sort((a, b) => {
    const priceA = comparableCommercialAmount(a, comparisonMode) || Number.POSITIVE_INFINITY;
    const priceB = comparableCommercialAmount(b, comparisonMode) || Number.POSITIVE_INFINITY;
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
    quotedAmount: comparableCommercialAmount(q, comparisonMode),
    deliveryDays: q.deliveryLeadDays ?? undefined,
    warrantyMonths: minLineWarrantyMonths(q),
    evaluationNotes: existingNotes[q.vendorId] ?? "",
    exGstTotal: Number(q.subtotalAmount) || 0,
    freightTotal: (q.lines ?? []).reduce(
      (sum, line) => sum + (Number(line.freightAmount) || 0),
      0,
    ),
    gstTotal: Math.max(
      0,
      Number(q.grandTotal) -
        (Number(q.subtotalAmount) || 0) -
        (q.lines ?? []).reduce(
          (sum, line) => sum + (Number(line.freightAmount) || 0),
          0,
        ),
    ),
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
      buyerRemarks: r.buyerRemarks ?? "",
      status: r.status ?? null,
      rejectionReason: r.rejectionReason ?? "",
      disqualifyReason: r.disqualifyReason ?? "",
      exGstTotal: Number(r.exGstTotal) || 0,
      freightTotal: Number(r.freightTotal) || 0,
      gstTotal: Number(r.gstTotal) || 0,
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
