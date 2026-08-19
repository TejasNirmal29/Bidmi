import type { Decimalish } from "./decimalish.mts";

export type LineInput = {
  rfqLineItemId: string;
  quantity: number;
  unitPrice: number;
  gstPercent?: number;
  discountPercent?: number;
  freightAmount?: number;
  warrantyMonths?: number;
  brandOffered?: string;
  lineRemarks?: string;
};

/** Minimum per-line warranty across a quotation (for ranking hints). */
export function minLineWarrantyMonths(
  lines: Array<{ warrantyMonths?: number | null }>,
  fallback?: number | null,
): number | undefined {
  const values = lines
    .map((l) => l.warrantyMonths)
    .filter((n): n is number => n != null && n >= 1);
  if (values.length) return Math.min(...values);
  return fallback ?? undefined;
}

export function computeLineTotals(lines: LineInput[]): {
  linesWithTotals: Array<LineInput & { lineTotal: number }>;
  subtotal: number;
  totalGst: number;
  grand: number;
} {
  let subtotal = 0;
  let totalGst = 0;
  let totalFreight = 0;

  const linesWithTotals = lines.map((l) => {
    const gstPct = l.gstPercent ?? 18;
    const discountPct = l.discountPercent ?? 0;
    const freight = l.freightAmount ?? 0;
    const baseAmount = l.unitPrice * l.quantity * (1 - discountPct / 100);
    const gstAmount = baseAmount * (gstPct / 100);
    const lineTotal = Math.round(baseAmount + gstAmount + freight);
    subtotal += baseAmount;
    totalGst += gstAmount;
    totalFreight += freight;
    return { ...l, lineTotal };
  });

  return {
    linesWithTotals,
    subtotal: Math.round(subtotal),
    totalGst: Math.round(totalGst),
    grand: Math.round(subtotal + totalGst + totalFreight),
  };
}

export function roundMoney(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/** Scale line unit prices so the recomputed grand total matches `targetGrand`. */
export function scaleQuoteToTargetGrand(
  lines: LineInput[],
  targetGrand: number,
): ReturnType<typeof computeLineTotals> {
  const current = computeLineTotals(lines);
  const target = Math.round(Number(targetGrand) || 0);
  if (target <= 0) {
    return current;
  }
  if (current.grand <= 0) {
    return current;
  }

  const factor = target / current.grand;
  const scaled = lines.map((line) => ({
    ...line,
    unitPrice: roundMoney(line.unitPrice * factor),
  }));
  let result = computeLineTotals(scaled);
  if (result.grand === target || !scaled.length) return result;

  const last = { ...scaled[scaled.length - 1] };
  const qty = last.quantity || 1;
  const gstPct = last.gstPercent ?? 18;
  const discountPct = last.discountPercent ?? 0;
  const delta = target - result.grand;
  const discountFactor = 1 - discountPct / 100;
  const gstFactor = 1 + gstPct / 100;
  const unitDelta = delta / (qty * discountFactor * gstFactor);
  last.unitPrice = Math.max(0.01, roundMoney(last.unitPrice + unitDelta));
  scaled[scaled.length - 1] = last;
  result = computeLineTotals(scaled);
  return result;
}

export type CommercialComparisonMode =
  | "GRAND_TOTAL"
  | "LANDED_COST"
  | "EX_GST_EXCLUDING_FREIGHT"
  | "INCL_GST_EXCLUDING_FREIGHT";

/** Amount used for L1 / commercial comparison (incl. or ex-GST landed). */
export function computeComparableCommercialAmount(
  quote: {
    grandTotal?: Decimalish;
    subtotalAmount?: Decimalish;
    lines?: Array<{ freightAmount?: Decimalish }>;
  },
  mode: CommercialComparisonMode | string = "GRAND_TOTAL",
): number {
  const grandTotal = Number(quote.grandTotal) || 0;
  const sub = Number(quote.subtotalAmount) || 0;
  const freightTotal = (quote.lines ?? []).reduce(
    (sum, line) => sum + (Number(line.freightAmount) || 0),
    0,
  );

  if (mode === "EX_GST_EXCLUDING_FREIGHT") {
    return Math.round(sub);
  }
  if (mode === "LANDED_COST") {
    // Ex-GST + Freight (landed cost)
    return Math.round(sub + freightTotal);
  }
  if (mode === "INCL_GST_EXCLUDING_FREIGHT") {
    // Incl. GST without freight (grandTotal includes freight, so subtract)
    return Math.round(grandTotal - freightTotal);
  }

  // Default: incl. GST + Freight
  return Math.round(grandTotal);
}
