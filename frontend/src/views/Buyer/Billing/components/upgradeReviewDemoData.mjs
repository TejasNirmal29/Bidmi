// Synthetic illustration fixtures only. Never use these values for a quote,
// invoice, payment, entitlement or renewal decision.
const syntheticPricesMinor = Object.freeze({
  BASIC: Object.freeze({ MONTH: 1_180_000, YEAR: 14_160_000 }),
  BUSINESS: Object.freeze({ MONTH: 2_360_000, YEAR: 28_320_000 }),
  ENTERPRISE: Object.freeze({ MONTH: 3_540_000, YEAR: 42_480_000 }),
});

export function getSyntheticUpgradeReview(sourcePlanCode, destinationPlanCode, interval) {
  const source = String(sourcePlanCode || "").toUpperCase();
  const destination = String(destinationPlanCode || "").toUpperCase();
  const cadence = interval === "YEAR" ? "YEAR" : interval === "MONTH" ? "MONTH" : null;
  const sourcePriceMinor = cadence ? syntheticPricesMinor[source]?.[cadence] : null;
  const destinationPriceMinor = cadence ? syntheticPricesMinor[destination]?.[cadence] : null;
  if (!sourcePriceMinor || !destinationPriceMinor || destinationPriceMinor <= sourcePriceMinor) return null;
  const unusedSourceMinor = Math.floor(sourcePriceMinor / 2);
  const destinationRemainderMinor = Math.floor(destinationPriceMinor / 2);
  return Object.freeze({
    sourcePriceMinor,
    destinationPriceMinor,
    remainingPeriodPercent: 50,
    unusedSourceMinor,
    destinationRemainderMinor,
    proposedPayableMinor: Math.max(0, destinationRemainderMinor - unusedSourceMinor),
    taxBreakdown: null,
    nextRenewal: null,
    synthetic: true,
    authoritative: false,
    chargeable: false,
  });
}
