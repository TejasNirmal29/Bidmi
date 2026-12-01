/** Commercial comparison / pricing basis — single source for buyer + vendor UIs. */

export const COMMERCIAL_COMPARISON_MODES = {
  EX_GST_EXCLUDING_FREIGHT: "EX_GST_EXCLUDING_FREIGHT",
  LANDED_COST: "LANDED_COST",
  INCL_GST_EXCLUDING_FREIGHT: "INCL_GST_EXCLUDING_FREIGHT",
  GRAND_TOTAL: "GRAND_TOTAL",
};

/** Buyer-facing option list (Create RFQ, evaluation settings). */
export const COMMERCIAL_COMPARISON_OPTIONS = [
  {
    value: COMMERCIAL_COMPARISON_MODES.EX_GST_EXCLUDING_FREIGHT,
    label: "Exclu. GST, Exclu. Freight",
    shortLabel: "Exclu. GST, Exclu. Freight",
  },
  {
    value: COMMERCIAL_COMPARISON_MODES.LANDED_COST,
    label: "Exclu. GST, Inclu. Freight",
    shortLabel: "Exclu. GST, Inclu. Freight",
  },
  {
    value: COMMERCIAL_COMPARISON_MODES.INCL_GST_EXCLUDING_FREIGHT,
    label: "Inclu. GST, Exclu. Freight",
    shortLabel: "Inclu. GST, Exclu. Freight",
  },
  {
    value: COMMERCIAL_COMPARISON_MODES.GRAND_TOTAL,
    label: "Inclu. GST, Inclu. Freight",
    shortLabel: "Inclu. GST, Inclu. Freight",
  },
];

export function resolveCommercialComparisonConfig(mode = "GRAND_TOTAL") {
  const includesFreight =
    mode === COMMERCIAL_COMPARISON_MODES.GRAND_TOTAL ||
    mode === COMMERCIAL_COMPARISON_MODES.LANDED_COST;
  const unitPriceIncludesGst =
    mode === COMMERCIAL_COMPARISON_MODES.GRAND_TOTAL ||
    mode === COMMERCIAL_COMPARISON_MODES.INCL_GST_EXCLUDING_FREIGHT;
  const isExGst = !unitPriceIncludesGst;

  return {
    mode,
    includesFreight,
    unitPriceIncludesGst,
    isExGst,
    unitPriceLabel: unitPriceIncludesGst
      ? "Unit price (incl. GST)"
      : "Unit price (ex-GST)",
    comparisonTotalLabel: includesFreight
      ? unitPriceIncludesGst
        ? "Final landed cost (incl. GST + freight)"
        : "Landed cost (ex-GST + freight)"
      : unitPriceIncludesGst
        ? "Total (incl. GST)"
        : "Total (ex-GST)",
    rankingAmountLabel: describeCommercialComparisonMode(mode),
  };
}

export function describeCommercialComparisonMode(mode = "GRAND_TOTAL") {
  const option = COMMERCIAL_COMPARISON_OPTIONS.find((row) => row.value === mode);
  return option?.label ?? "Incl. GST + Freight";
}

export function describeCommercialComparisonShort(mode = "GRAND_TOTAL") {
  const option = COMMERCIAL_COMPARISON_OPTIONS.find((row) => row.value === mode);
  return option?.shortLabel ?? "Incl. GST + Freight";
}

/** What the vendor is asked to enter — shown as helper text on the quote form. */
export function describeVendorQuoteRequirements(mode = "GRAND_TOTAL") {
  const config = resolveCommercialComparisonConfig(mode);
  const fields = ["quantity", config.unitPriceLabel.toLowerCase()];
  if (config.includesFreight) {
    fields.push("freight per line");
  }
  fields.push("warranty (months)", "GST %");
  return `Enter ${fields.join(", ")} for each line, plus delivery lead time and payment terms.`;
}

/** Fields vendors must complete for line pricing (for compact layouts). */
export function vendorLineFieldKeys(mode = "GRAND_TOTAL") {
  const config = resolveCommercialComparisonConfig(mode);
  const keys = ["quantity", "unitPrice", "gstPercent", "warrantyMonths"];
  if (config.includesFreight) keys.push("freightAmount");
  return keys;
}
