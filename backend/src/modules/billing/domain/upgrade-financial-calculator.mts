export type TaxTreatment = "TAX_INCLUSIVE_18_GST" | "TAX_EXCLUSIVE_18_GST" | "UNRESOLVED";

export interface UpgradeFinancialInput {
  actualSourcePaidMinor: number;
  previousRefundsMinor?: number;
  appliedDiscountMinor?: number;
  priorCreditAppliedMinor?: number;
  destinationPeriodPriceMinor: number;
  providerPeriodStart: Date | string;
  providerPeriodEnd: Date | string;
  quoteInstant: Date | string;
  taxTreatment?: TaxTreatment;
  interval: "MONTH" | "YEAR";
}

export interface UpgradeFinancialCalculation {
  approvalStatus: "PROPOSED_NOT_APPROVED";
  authoritative: false;
  chargeable: false;
  currency: "INR";
  periodDurationMs: number;
  remainingDurationMs: number;
  eligibleSourcePaidMinor: number;
  unusedSourceCreditMinor: number;
  destinationRemainderMinor: number;
  netUpgradeDifferenceMinor: number;
  payableMinor: number;
  excessSourceCreditMinor: number;
  taxTreatment: TaxTreatment;
  taxableValueMinor: number | null;
  gstAmountMinor: number | null;
  totalWithGstMinor: number;
  providerLimitAssessment: "UNVERIFIED_ACCOUNT_AND_PAYMENT_METHOD_SPECIFIC";
}

function toTimestamp(value: Date | string, label: string): number {
  const ms = (value instanceof Date ? value : new Date(value)).getTime();
  if (!Number.isSafeInteger(ms)) throw new RangeError(`${label} must be a valid date`);
  return ms;
}

function toNonNegativeBigInt(value: number | undefined, label: string): bigint {
  const v = value ?? 0;
  if (!Number.isSafeInteger(v) || v < 0) throw new RangeError(`${label} must be a non-negative safe integer`);
  return BigInt(v);
}

function halfUpRatio(amount: bigint, numerator: bigint, denominator: bigint): bigint {
  return (2n * amount * numerator + denominator) / (2n * denominator);
}

function toSafeInt(value: bigint, label: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError(`${label} exceeds safe integer bounds`);
  }
  return Number(value);
}

export function calculateProvisionalUpgradeFinancials(
  input: UpgradeFinancialInput,
): UpgradeFinancialCalculation {
  const paid = toNonNegativeBigInt(input.actualSourcePaidMinor, "actualSourcePaidMinor");
  const refunds = toNonNegativeBigInt(input.previousRefundsMinor, "previousRefundsMinor");
  const discount = toNonNegativeBigInt(input.appliedDiscountMinor, "appliedDiscountMinor");
  const priorCredit = toNonNegativeBigInt(input.priorCreditAppliedMinor, "priorCreditAppliedMinor");
  const destination = toNonNegativeBigInt(input.destinationPeriodPriceMinor, "destinationPeriodPriceMinor");

  if (paid <= 0n || destination <= 0n) {
    throw new RangeError("actualSourcePaidMinor and destinationPeriodPriceMinor must be positive");
  }

  const eligibleSource = paid - refunds - discount - priorCredit;
  if (eligibleSource < 0n) {
    throw new RangeError("Deductions exceed actualSourcePaidMinor");
  }

  const startMs = toTimestamp(input.providerPeriodStart, "providerPeriodStart");
  const endMs = toTimestamp(input.providerPeriodEnd, "providerPeriodEnd");
  const quoteMs = toTimestamp(input.quoteInstant, "quoteInstant");

  if (endMs <= startMs) throw new RangeError("providerPeriodEnd must follow providerPeriodStart");
  if (quoteMs < startMs || quoteMs >= endMs) {
    throw new RangeError("quoteInstant must be within [providerPeriodStart, providerPeriodEnd)");
  }

  const duration = BigInt(endMs - startMs);
  const remaining = BigInt(endMs - quoteMs);

  const unusedSource = halfUpRatio(eligibleSource, remaining, duration);
  const destinationRemainder = halfUpRatio(destination, remaining, duration);
  const netDifference = destinationRemainder - unusedSource;
  const rawPayable = netDifference > 0n ? netDifference : 0n;
  const excessCredit = netDifference < 0n ? -netDifference : 0n;

  const taxTreatment: TaxTreatment = input.taxTreatment ?? "UNRESOLVED";
  let taxableValueMinor: number | null = null;
  let gstAmountMinor: number | null = null;
  let totalWithGst = rawPayable;

  if (taxTreatment === "TAX_INCLUSIVE_18_GST") {
    // 18% GST included: taxable = round(total * 100 / 118), gst = total - taxable
    const taxable = halfUpRatio(rawPayable, 100n, 118n);
    const gst = rawPayable - taxable;
    taxableValueMinor = toSafeInt(taxable, "taxableValueMinor");
    gstAmountMinor = toSafeInt(gst, "gstAmountMinor");
    totalWithGst = rawPayable;
  } else if (taxTreatment === "TAX_EXCLUSIVE_18_GST") {
    const gst = halfUpRatio(rawPayable, 18n, 100n);
    taxableValueMinor = toSafeInt(rawPayable, "taxableValueMinor");
    gstAmountMinor = toSafeInt(gst, "gstAmountMinor");
    totalWithGst = rawPayable + gst;
  }

  const totalMinor = toSafeInt(totalWithGst, "totalWithGstMinor");
  return {
    approvalStatus: "PROPOSED_NOT_APPROVED",
    authoritative: false,
    chargeable: false,
    currency: "INR",
    periodDurationMs: endMs - startMs,
    remainingDurationMs: endMs - quoteMs,
    eligibleSourcePaidMinor: toSafeInt(eligibleSource, "eligibleSourcePaidMinor"),
    unusedSourceCreditMinor: toSafeInt(unusedSource, "unusedSourceCreditMinor"),
    destinationRemainderMinor: toSafeInt(destinationRemainder, "destinationRemainderMinor"),
    netUpgradeDifferenceMinor: toSafeInt(netDifference, "netUpgradeDifferenceMinor"),
    payableMinor: toSafeInt(rawPayable, "payableMinor"),
    excessSourceCreditMinor: toSafeInt(excessCredit, "excessSourceCreditMinor"),
    taxTreatment,
    taxableValueMinor,
    gstAmountMinor,
    totalWithGstMinor: totalMinor,
    providerLimitAssessment: "UNVERIFIED_ACCOUNT_AND_PAYMENT_METHOD_SPECIFIC",
  };
}
