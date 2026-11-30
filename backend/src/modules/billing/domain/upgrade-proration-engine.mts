/**
 * Non-authoritative Test Mode calculation. This module has no provider, tax,
 * invoice, payment or entitlement dependencies and is not used by runtime APIs.
 */
export const PROPOSED_UPGRADE_PRORATION_POLICY_VERSION = "BIDMI_UPGRADE_PRORATION_PROPOSAL_V1" as const;

export interface ProposedUpgradeProrationPolicy {
  version: typeof PROPOSED_UPGRADE_PRORATION_POLICY_VERSION;
  approvalStatus: "PROPOSED_NOT_APPROVED";
  timeBasis: "EXACT_ELAPSED_MILLISECONDS";
  rounding: "HALF_UP_PER_COMPONENT";
  currency: "INR";
  taxBasis: "UNRESOLVED";
}

export const PROPOSED_UPGRADE_PRORATION_POLICY: ProposedUpgradeProrationPolicy = Object.freeze({
  version: PROPOSED_UPGRADE_PRORATION_POLICY_VERSION,
  approvalStatus: "PROPOSED_NOT_APPROVED",
  timeBasis: "EXACT_ELAPSED_MILLISECONDS",
  rounding: "HALF_UP_PER_COMPONENT",
  currency: "INR",
  taxBasis: "UNRESOLVED",
});

export interface UpgradeProrationInput {
  /** Caller must provide an amount derived from verified evidence; this engine does not verify it. */
  eligibleSourcePaidMinor: number;
  destinationPeriodPriceMinor: number;
  providerPeriodStart: Date | string;
  providerPeriodEnd: Date | string;
  quoteInstant: Date | string;
}

export interface ProposedUpgradeProration {
  policy: ProposedUpgradeProrationPolicy;
  periodDurationMs: number;
  remainingDurationMs: number;
  unusedSourceMinor: number;
  destinationRemainderMinor: number;
  proposedDifferenceMinor: number;
  proposedPayableMinor: number;
  excessSourceValueMinor: number;
  authoritative: false;
  chargeable: false;
  taxBreakdown: null;
  invoiceIssuable: false;
}

function timestamp(value: Date | string, name: string): number {
  const result = (value instanceof Date ? value : new Date(value)).getTime();
  if (!Number.isSafeInteger(result)) throw new RangeError(`${name} must be a valid timestamp`);
  return result;
}

function paise(value: number, name: string): bigint {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be non-negative integer paise`);
  return BigInt(value);
}

function halfUp(amount: bigint, numerator: bigint, denominator: bigint): bigint {
  return (2n * amount * numerator + denominator) / (2n * denominator);
}

function safeNumber(value: bigint, name: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError(`${name} exceeds safe integer range`);
  return Number(value);
}

export function calculateProposedUpgradeProration(
  input: UpgradeProrationInput,
  policy: ProposedUpgradeProrationPolicy = PROPOSED_UPGRADE_PRORATION_POLICY,
): ProposedUpgradeProration {
  if (policy.version !== PROPOSED_UPGRADE_PRORATION_POLICY_VERSION || policy.approvalStatus !== "PROPOSED_NOT_APPROVED" ||
      policy.timeBasis !== "EXACT_ELAPSED_MILLISECONDS" || policy.rounding !== "HALF_UP_PER_COMPONENT" ||
      policy.currency !== "INR" || policy.taxBasis !== "UNRESOLVED") {
    throw new Error("This engine accepts only the explicitly non-approved proposal policy");
  }
  const source = paise(input.eligibleSourcePaidMinor, "eligibleSourcePaidMinor");
  const destination = paise(input.destinationPeriodPriceMinor, "destinationPeriodPriceMinor");
  if (source <= 0n || destination <= 0n) throw new RangeError("Both amounts must be positive paise values");
  const start = timestamp(input.providerPeriodStart, "providerPeriodStart");
  const end = timestamp(input.providerPeriodEnd, "providerPeriodEnd");
  const quote = timestamp(input.quoteInstant, "quoteInstant");
  if (end <= start) throw new RangeError("provider period end must follow start");
  if (quote < start || quote >= end) throw new RangeError("quote instant must be inside the paid period");

  const duration = BigInt(end - start);
  const remaining = BigInt(end - quote);
  const unusedSource = halfUp(source, remaining, duration);
  const destinationRemainder = halfUp(destination, remaining, duration);
  const difference = destinationRemainder - unusedSource;
  return {
    policy,
    periodDurationMs: end - start,
    remainingDurationMs: end - quote,
    unusedSourceMinor: safeNumber(unusedSource, "unusedSourceMinor"),
    destinationRemainderMinor: safeNumber(destinationRemainder, "destinationRemainderMinor"),
    proposedDifferenceMinor: safeNumber(difference, "proposedDifferenceMinor"),
    proposedPayableMinor: safeNumber(difference > 0n ? difference : 0n, "proposedPayableMinor"),
    excessSourceValueMinor: safeNumber(difference < 0n ? -difference : 0n, "excessSourceValueMinor"),
    authoritative: false,
    chargeable: false,
    taxBreakdown: null,
    invoiceIssuable: false,
  };
}
