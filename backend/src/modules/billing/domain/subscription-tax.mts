export const PROPOSED_GST_18_BASIS_POINTS = 1_800;

export interface SubscriptionTaxInput {
  baseAmountMinor: number;
  rateBasisPoints: number;
  currency: string;
  applicable: boolean;
  policyApproved: boolean;
  taxPolicyRef: string;
  taxClassification: string;
}

export interface SubscriptionTaxResult {
  baseAmountMinor: number;
  taxAmountMinor: number;
  totalPayableMinor: number;
  currency: string;
  rateBasisPoints: number;
  taxPolicyRef: string;
  taxClassification: string;
}

export type SubscriptionGstComponents =
  | { treatment: "IGST"; igstMinor: number; cgstMinor: 0; sgstMinor: 0 }
  | { treatment: "CGST_SGST"; igstMinor: 0; cgstMinor: number; sgstMinor: number };

/** Calculates exclusive tax only after a caller has established approved policy and applicability. */
export function calculateSubscriptionTax(input: SubscriptionTaxInput): SubscriptionTaxResult {
  if (!input.policyApproved || !input.taxPolicyRef.trim()) throw new Error("Approved subscription tax policy is required");
  if (!input.applicable) throw new Error("Subscription tax is not applicable to this billing context");
  if (!Number.isSafeInteger(input.baseAmountMinor) || input.baseAmountMinor <= 0) throw new RangeError("Base amount must be a positive minor-unit integer");
  if (!Number.isSafeInteger(input.rateBasisPoints) || input.rateBasisPoints <= 0 || input.rateBasisPoints > 10_000) throw new RangeError("Tax rate basis points are invalid");
  if (!/^[A-Z]{3}$/.test(input.currency)) throw new TypeError("Currency must be an uppercase ISO code");
  if (!input.taxClassification.trim()) throw new TypeError("Tax classification is required");

  const numerator = BigInt(input.baseAmountMinor) * BigInt(input.rateBasisPoints);
  const denominator = 10_000n;
  const taxAmount = (numerator + denominator / 2n) / denominator;
  const total = BigInt(input.baseAmountMinor) + taxAmount;
  if (taxAmount > BigInt(Number.MAX_SAFE_INTEGER) || total > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError("Taxed total exceeds safe integer minor-unit range");

  return {
    baseAmountMinor: input.baseAmountMinor,
    taxAmountMinor: Number(taxAmount),
    totalPayableMinor: Number(total),
    currency: input.currency,
    rateBasisPoints: input.rateBasisPoints,
    taxPolicyRef: input.taxPolicyRef,
    taxClassification: input.taxClassification,
  };
}

/** Splits an already tax-inclusive provider charge. The returned total remains the gross charge. */
export function splitInclusiveSubscriptionTax(input: Omit<SubscriptionTaxInput, "baseAmountMinor"> & { grossAmountMinor: number }): SubscriptionTaxResult {
  if (!input.policyApproved || !input.taxPolicyRef.trim()) throw new Error("Approved subscription tax policy is required");
  if (!input.applicable) throw new Error("Subscription tax is not applicable to this billing context");
  if (!Number.isSafeInteger(input.grossAmountMinor) || input.grossAmountMinor <= 0) throw new RangeError("Gross amount must be a positive minor-unit integer");
  if (!Number.isSafeInteger(input.rateBasisPoints) || input.rateBasisPoints <= 0 || input.rateBasisPoints > 10_000) throw new RangeError("Tax rate basis points are invalid");
  if (!/^[A-Z]{3}$/.test(input.currency)) throw new TypeError("Currency must be an uppercase ISO code");
  if (!input.taxClassification.trim()) throw new TypeError("Tax classification is required");

  const gross = BigInt(input.grossAmountMinor);
  const denominator = 10_000n + BigInt(input.rateBasisPoints);
  const base = (gross * 10_000n + denominator / 2n) / denominator;
  const tax = gross - base;
  if (base <= 0n || tax < 0n) throw new RangeError("Inclusive tax split is invalid");
  return {
    baseAmountMinor: Number(base),
    taxAmountMinor: Number(tax),
    totalPayableMinor: input.grossAmountMinor,
    currency: input.currency,
    rateBasisPoints: input.rateBasisPoints,
    taxPolicyRef: input.taxPolicyRef,
    taxClassification: input.taxClassification,
  };
}

/** Applies a jurisdiction result supplied by an approved resolver; this function never infers inter/intra-state treatment. */
export function splitInclusiveSubscriptionGst(input: Omit<SubscriptionTaxInput, "baseAmountMinor"> & {
  grossAmountMinor: number;
  treatment: "IGST" | "CGST_SGST";
}): SubscriptionTaxResult & SubscriptionGstComponents {
  const split = splitInclusiveSubscriptionTax(input);
  if (input.treatment === "IGST") return { ...split, treatment: "IGST", igstMinor: split.taxAmountMinor, cgstMinor: 0, sgstMinor: 0 };
  const cgstMinor = Math.floor(split.taxAmountMinor / 2);
  const sgstMinor = split.taxAmountMinor - cgstMinor;
  return { ...split, treatment: "CGST_SGST", igstMinor: 0, cgstMinor, sgstMinor };
}
