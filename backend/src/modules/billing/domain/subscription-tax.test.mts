import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateSubscriptionTax, PROPOSED_GST_18_BASIS_POINTS, splitInclusiveSubscriptionGst, splitInclusiveSubscriptionTax } from "./subscription-tax.mts";
import { RAZORPAY_PLAN_CANDIDATES } from "./razorpay-plan-candidates.mts";

const cases = [
  [1_000_000, 180_000, 1_180_000],
  [12_000_000, 2_160_000, 14_160_000],
  [2_000_000, 360_000, 2_360_000],
  [24_000_000, 4_320_000, 28_320_000],
  [3_000_000, 540_000, 3_540_000],
  [36_000_000, 6_480_000, 42_480_000],
] as const;

test("proposed 18% exclusive GST uses integer paise arithmetic for all six plan prices", () => {
  for (const [baseAmountMinor, taxAmountMinor, totalPayableMinor] of cases) {
    assert.deepEqual(calculateSubscriptionTax({
      baseAmountMinor,
      rateBasisPoints: PROPOSED_GST_18_BASIS_POINTS,
      currency: "INR",
      applicable: true,
      policyApproved: true,
      taxPolicyRef: "synthetic-test-policy",
      taxClassification: "GST_CLASSIFICATION_PENDING_FIXTURE",
    }), {
      baseAmountMinor, taxAmountMinor, totalPayableMinor, currency: "INR",
      rateBasisPoints: 1_800, taxPolicyRef: "synthetic-test-policy",
      taxClassification: "GST_CLASSIFICATION_PENDING_FIXTURE",
    });
  }
});

test("tax rounds to the nearest paise with half paise rounded up", () => {
  const calculate = (baseAmountMinor: number) => calculateSubscriptionTax({
    baseAmountMinor, rateBasisPoints: 1_800, currency: "INR", applicable: true,
    policyApproved: true, taxPolicyRef: "synthetic-test-policy", taxClassification: "TEST",
  }).taxAmountMinor;
  assert.equal(calculate(1), 0);
  assert.equal(calculate(2), 0);
  assert.equal(calculate(3), 1);
});

test("tax calculation fails closed when approval or applicability is absent", () => {
  const input = { baseAmountMinor: 1_000_000, rateBasisPoints: 1_800, currency: "INR", applicable: true, policyApproved: true, taxPolicyRef: "approved-ref", taxClassification: "TEST" };
  assert.throws(() => calculateSubscriptionTax({ ...input, policyApproved: false }), /approved subscription tax policy/i);
  assert.throws(() => calculateSubscriptionTax({ ...input, applicable: false }), /not applicable/i);
  assert.throws(() => calculateSubscriptionTax({ ...input, taxPolicyRef: " " }), /approved subscription tax policy/i);
});

test("six operator-supplied provider plans remain unique GST-inclusive candidates", () => {
  assert.deepEqual(RAZORPAY_PLAN_CANDIDATES.map(({ key, razorpayPlanId, baseAmountMinor, proposedTaxMinor, grossAmountMinor }) =>
    [key, razorpayPlanId, baseAmountMinor, proposedTaxMinor, grossAmountMinor]), [
    ["BASIC_MONTH", "plan_UBrGlh4ZKG7pX5", 2_499_900, 449_982, 2_949_882],
    ["BASIC_YEAR", "plan_UBrGm1b9Xuk8Iw", 28_498_860, 5_129_795, 33_628_655],
    ["BUSINESS_MONTH", "plan_UBrGmKMWXgAgdY", 4_999_900, 899_982, 5_899_882],
    ["BUSINESS_YEAR", "plan_UBrGmcWTkILaOv", 56_998_860, 10_259_795, 67_258_655],
    ["ENTERPRISE_MONTH", "plan_UBrGmt3It1tDeM", 9_999_900, 1_799_982, 11_799_882],
    ["ENTERPRISE_YEAR", "plan_UBrGnAdgbQBMPv", 113_998_860, 20_519_795, 134_518_655],
  ]);
  assert.equal(RAZORPAY_PLAN_CANDIDATES.length, 6);
  assert.equal(new Set(RAZORPAY_PLAN_CANDIDATES.map((candidate) => candidate.razorpayPlanId)).size, 6);
  for (const candidate of RAZORPAY_PLAN_CANDIDATES) {
    assert.match(candidate.razorpayPlanId, /^plan_[A-Za-z0-9_-]+$/);
    assert.equal(candidate.status, "APPROVED_TEST_MODE");
    assert.equal(candidate.application, "BIDMI");
    assert.equal(candidate.baseAmountMinor + candidate.proposedTaxMinor, candidate.grossAmountMinor);
  }
});

test("gross provider amounts split into base and tax when inclusive tax policy is applied", () => {
  const split = splitInclusiveSubscriptionTax({
    grossAmountMinor: 1_180_000,
    rateBasisPoints: PROPOSED_GST_18_BASIS_POINTS,
    currency: "INR",
    applicable: true,
    policyApproved: true,
    taxPolicyRef: "synthetic-approved-policy",
    taxClassification: "SYNTHETIC_CLASSIFICATION",
  });
  assert.equal(split.baseAmountMinor, 1_000_000);
  assert.equal(split.taxAmountMinor, 180_000);
  assert.equal(split.totalPayableMinor, 1_180_000);
});

test("approved jurisdiction component treatment allocates tax without changing gross", () => {
  const common = { grossAmountMinor: 1_180_000, rateBasisPoints: 1_800, currency: "INR", applicable: true, policyApproved: true, taxPolicyRef: "FIN-TAX-APPROVAL-1", taxClassification: "SYNTHETIC_CLASSIFICATION" };
  const interState = splitInclusiveSubscriptionGst({ ...common, treatment: "IGST" });
  assert.deepEqual([interState.baseAmountMinor, interState.igstMinor, interState.cgstMinor, interState.sgstMinor, interState.totalPayableMinor], [1_000_000, 180_000, 0, 0, 1_180_000]);
  const intraState = splitInclusiveSubscriptionGst({ ...common, treatment: "CGST_SGST" });
  assert.deepEqual([intraState.baseAmountMinor, intraState.igstMinor, intraState.cgstMinor, intraState.sgstMinor, intraState.totalPayableMinor], [1_000_000, 0, 90_000, 90_000, 1_180_000]);
});
