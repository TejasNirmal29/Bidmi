import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateAnnualDiscountedPriceMinor,
  FIXED_PAID_PLAN_CODES,
  FIXED_PLAN_PRICE_PROPOSALS,
  isFixedBillingInterval,
  isFixedPaidPlanCode,
} from "./fixed-plan-pricing.mts";

test("fixed paid catalog has exactly Basic, Business, and Enterprise proposals", () => {
  assert.deepEqual(FIXED_PAID_PLAN_CODES, ["BASIC", "BUSINESS", "ENTERPRISE"]);
  assert.deepEqual(FIXED_PLAN_PRICE_PROPOSALS.map((plan) => plan.code), [...FIXED_PAID_PLAN_CODES]);
  for (const plan of FIXED_PLAN_PRICE_PROPOSALS) assert.deepEqual(plan.prices.map((price) => price.interval), ["MONTH", "YEAR"]);
});

test("fixed plan prices are INR GST-exclusive minor units with 5% annual discount and exact paise precision", () => {
  const amounts = Object.fromEntries(FIXED_PLAN_PRICE_PROPOSALS.map((plan) => [plan.code, plan.prices.map((price) => price.amountMinor)]));
  assert.deepEqual(amounts, {
    BASIC: [2_499_900, 28_498_860],
    BUSINESS: [4_999_900, 56_998_860],
    ENTERPRISE: [9_999_900, 113_998_860],
  });
  for (const plan of FIXED_PLAN_PRICE_PROPOSALS) {
    const monthly = plan.prices.find((p) => p.interval === "MONTH")!.amountMinor;
    const yearly = plan.prices.find((p) => p.interval === "YEAR")!.amountMinor;
    assert.equal(yearly, calculateAnnualDiscountedPriceMinor(monthly));
  }
  assert.ok(FIXED_PLAN_PRICE_PROPOSALS.flatMap((plan) => plan.prices).every((price) => price.currency === "INR" && price.gstTreatment === "EXCLUDED"));
  assert.ok(FIXED_PLAN_PRICE_PROPOSALS.flatMap((plan) => plan.prices).every((price) => price.proposedGstRateBasisPoints === 1_800 && price.displayMode === "FIXED_DRAFT"));
});

test("fixed plan and interval validators fail closed", () => {
  assert.equal(isFixedPaidPlanCode("BUSINESS"), true);
  assert.equal(isFixedPaidPlanCode("CUSTOM"), false);
  assert.equal(isFixedBillingInterval("YEAR"), true);
  assert.equal(isFixedBillingInterval("WEEK"), false);
});
