import { Prisma } from "@prisma/client.ts";

export interface VendorQuoteForEvaluation {
  id: string;
  vendorId: string;
  vendorName: string;
  status: string;
  unitPrice: Prisma.Decimal | null;
  quantityOffered: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  shippingAmount: Prisma.Decimal;
  currency: string;
  validUntil: Date | null;
}

export function evaluateItemVendorQuotes(
  requestedQuantity: Prisma.Decimal,
  quotes: VendorQuoteForEvaluation[],
  now = new Date(),
) {
  const evaluated = quotes.map((quote) => {
    let exclusionReason: string | null = null;
    if (quote.status !== "SUBMITTED") exclusionReason = "Not submitted";
    else if (quote.validUntil && quote.validUntil < now) exclusionReason = "Expired";
    else if (!quote.unitPrice || quote.quantityOffered.lt(requestedQuantity)) exclusionReason = "Insufficient offered quantity";
    if (exclusionReason) return {
      sourcingId: quote.id, vendorId: quote.vendorId, vendorName: quote.vendorName, currency: quote.currency,
      status: quote.status, exclusionReason, rank: null as string | null, evaluatedUnitCost: null as string | null,
      evaluatedTotal: null as string | null, sortCost: null as Prisma.Decimal | null,
    };

    const goodsSubtotal = quote.unitPrice!.mul(quote.quantityOffered);
    const beforeTax = goodsSubtotal.sub(quote.discountAmount).add(quote.shippingAmount);
    if (beforeTax.isNegative()) return {
      sourcingId: quote.id, vendorId: quote.vendorId, vendorName: quote.vendorName, currency: quote.currency,
      status: quote.status, exclusionReason: "Invalid negative pre-tax total", rank: null as string | null,
      evaluatedUnitCost: null as string | null, evaluatedTotal: null as string | null, sortCost: null as Prisma.Decimal | null,
    };
    // GST is not inferred for sourcing quotes; no rate is collected or fabricated here.
    const landedTotal = beforeTax;
    const unitCost = landedTotal.div(quote.quantityOffered);
    return {
      sourcingId: quote.id, vendorId: quote.vendorId, vendorName: quote.vendorName, currency: quote.currency,
      status: quote.status, exclusionReason: null as string | null, rank: null as string | null,
      evaluatedUnitCost: unitCost.toDecimalPlaces(2).toFixed(2),
      evaluatedTotal: unitCost.mul(requestedQuantity).toDecimalPlaces(2).toFixed(2),
      sortCost: unitCost,
    };
  });

  const comparableCurrencies = new Map<string, typeof evaluated>();
  for (const quote of evaluated) {
    if (quote.exclusionReason || !quote.sortCost) continue;
    const group = comparableCurrencies.get(quote.currency) ?? [];
    group.push(quote);
    comparableCurrencies.set(quote.currency, group);
  }
  for (const group of comparableCurrencies.values()) {
    group.sort((left, right) => left.sortCost!.comparedTo(right.sortCost!) || left.vendorName.localeCompare(right.vendorName));
    let previousCost: Prisma.Decimal | null = null;
    let place = 0;
    group.forEach((quote, index) => {
      if (previousCost === null || !quote.sortCost!.equals(previousCost)) place = index + 1;
      previousCost = quote.sortCost;
      quote.rank = place <= 3 ? `L${place}` : null;
    });
  }
  return evaluated.map(({ sortCost: _sortCost, ...quote }) => quote);
}
