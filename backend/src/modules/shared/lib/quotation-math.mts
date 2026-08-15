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

export type CommercialComparisonMode = "GRAND_TOTAL" | "LANDED_COST";

/** Amount used for L1 / commercial comparison (incl. or ex-GST landed). */
export function computeComparableCommercialAmount(
  quote: {
    grandTotal?: Decimalish;
    subtotalAmount?: Decimalish;
    lines?: Array<{ freightAmount?: Decimalish }>;
  },
  mode: CommercialComparisonMode | string = "GRAND_TOTAL",
): number {
  if (mode === "LANDED_COST") {
    const sub = Number(quote.subtotalAmount) || 0;
    const freight = (quote.lines ?? []).reduce(
      (sum, line) => sum + (Number(line.freightAmount) || 0),
      0,
    );
    return Math.round(sub + freight);
  }
  return Number(quote.grandTotal) || 0;
}
