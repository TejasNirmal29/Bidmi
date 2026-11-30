/**
 * PROVISIONAL / NON-CHARGEABLE experiment only.
 *
 * This module is intentionally not imported by any API, checkout, webhook,
 * reconciliation, provider, entitlement, or invoice runtime path. Its result is
 * not an approved price/tax quote, evidence validation, authorization, invoice,
 * credit note, or permission to collect money or mutate a subscription.
 *
 * Provisional arithmetic assumption: prorate each same-interval amount linearly
 * by exact provider-period milliseconds remaining / total; round each component
 * to the nearest paise with half-up rounding; expose positive difference only.
 * Finance/Tax must approve or replace this rule before any customer display or
 * financial effect.
 */

export const PROVISIONAL_UPGRADE_QUOTE_POLICY = "PROVISIONAL_LINEAR_TIME_HALF_UP_V1" as const;

export interface ProvisionalUpgradeQuoteInput {
  /** Caller-supplied amount solely for arithmetic experiments; this module does not authenticate it. */
  sourcePaidAmountMinor: number;
  /** Same-period destination catalog price solely for arithmetic experiments. */
  destinationPeriodAmountMinor: number;
  providerPeriodStart: Date | string;
  providerPeriodEnd: Date | string;
  quotedAt: Date | string;
}

export interface ProvisionalUpgradeQuote {
  policy: typeof PROVISIONAL_UPGRADE_QUOTE_POLICY;
  previewOnly: true;
  authoritative: false;
  chargeable: false;
  paymentCreationAllowed: false;
  invoiceIssuable: false;
  evidenceValidated: false;
  periodDurationMs: number;
  remainingDurationMs: number;
  sourceUnusedValueMinor: number;
  destinationRemainderValueMinor: number;
  rawDifferenceMinor: number;
  positiveDifferenceMinor: number;
  excessSourceValueMinor: number;
  currencyBasis: "UNRESOLVED";
  taxBasis: "UNRESOLVED";
}

function validDate(value: Date | string, label: string): number {
  const date = value instanceof Date ? value : new Date(value);
  const timestamp = date.getTime();
  if (!Number.isFinite(timestamp)) throw new RangeError(`${label} must be a valid timestamp`);
  return timestamp;
}

function paiseAmount(value: number, label: string): bigint {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer number of paise`);
  }
  return BigInt(value);
}

function prorateHalfUp(amountMinor: bigint, remainingMs: bigint, durationMs: bigint): bigint {
  const numerator = amountMinor * remainingMs;
  return (2n * numerator + durationMs) / (2n * durationMs);
}

/**
 * Compute a same-period arithmetic preview only. Do not import this helper into
 * runtime billing code until the policies named above have been approved.
 */
export function calculateProvisionalUpgradeQuote(input: ProvisionalUpgradeQuoteInput): ProvisionalUpgradeQuote {
  const source = paiseAmount(input.sourcePaidAmountMinor, "sourcePaidAmountMinor");
  const destination = paiseAmount(input.destinationPeriodAmountMinor, "destinationPeriodAmountMinor");
  if (source === 0n || destination === 0n) throw new RangeError("Both provisional plan amounts must be positive");

  const startMs = validDate(input.providerPeriodStart, "providerPeriodStart");
  const endMs = validDate(input.providerPeriodEnd, "providerPeriodEnd");
  const quoteMs = validDate(input.quotedAt, "quotedAt");
  if (endMs <= startMs) throw new RangeError("providerPeriodEnd must be after providerPeriodStart");
  if (quoteMs < startMs || quoteMs >= endMs) throw new RangeError("quotedAt must fall inside the provider period");

  const durationMs = BigInt(endMs - startMs);
  const remainingMs = BigInt(endMs - quoteMs);
  const sourceUnused = prorateHalfUp(source, remainingMs, durationMs);
  const destinationRemainder = prorateHalfUp(destination, remainingMs, durationMs);
  const difference = destinationRemainder - sourceUnused;
  const positiveDifference = difference > 0n ? difference : 0n;
  const excessSource = difference < 0n ? -difference : 0n;

  const safeNumber = (value: bigint, label: string) => {
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError(`${label} exceeds the safe integer range`);
    return Number(value);
  };

  return {
    policy: PROVISIONAL_UPGRADE_QUOTE_POLICY,
    previewOnly: true,
    authoritative: false,
    chargeable: false,
    paymentCreationAllowed: false,
    invoiceIssuable: false,
    evidenceValidated: false,
    periodDurationMs: endMs - startMs,
    remainingDurationMs: endMs - quoteMs,
    sourceUnusedValueMinor: safeNumber(sourceUnused, "sourceUnusedValueMinor"),
    destinationRemainderValueMinor: safeNumber(destinationRemainder, "destinationRemainderValueMinor"),
    rawDifferenceMinor: safeNumber(difference, "rawDifferenceMinor"),
    positiveDifferenceMinor: safeNumber(positiveDifference, "positiveDifferenceMinor"),
    excessSourceValueMinor: safeNumber(excessSource, "excessSourceValueMinor"),
    currencyBasis: "UNRESOLVED",
    taxBasis: "UNRESOLVED",
  };
}
